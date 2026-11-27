import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ApiError, errorMessage } from '../api/client';
import { convertFile, useDocument } from '../api/hooks';
import type { ConflictDetails, DocumentDetail } from '../api/types';
import { AppHeader } from '../components/AppHeader';
import { EditorToolbar } from '../components/EditorToolbar';
import { FilePicker } from '../components/FilePicker';
import { RoleBadge } from '../components/RoleBadge';
import { SaveIndicator } from '../components/SaveIndicator';
import { ShareDialog } from '../components/ShareDialog';
import { Spinner } from '../components/Spinner';
import { useToast } from '../components/Toast';
import { useAuth } from '../auth/AuthContext';
import { useAutosave } from '../hooks/useAutosave';
import { downloadText, htmlToMarkdown, safeFilename } from '../lib/export';
import { timeAgo } from '../lib/format';

/** How often an open document checks for edits made by other people. */
const REMOTE_POLL_MS = 5000;

export function EditorPage() {
  const { id = '' } = useParams();
  const doc = useDocument(id);

  if (doc.isPending) return <Spinner fullPage label="Loading document" />;
  if (doc.isError) {
    const missing = doc.error instanceof ApiError && [400, 404].includes(doc.error.status);
    return (
      <div className="app-shell">
        <AppHeader />
        <main className="empty-state" role="alert">
          <h1>{missing ? 'Document not found' : 'Could not open document'}</h1>
          <p className="muted">
            {missing ? 'It may have been deleted, or you no longer have access.' : errorMessage(doc.error)}
          </p>
          <Link to="/" className="btn btn-primary">
            Back to documents
          </Link>
        </main>
      </div>
    );
  }
  // Keyed by id so switching documents builds a fresh editor + save queue.
  return <DocumentEditor key={doc.data.id} initial={doc.data} />;
}

function DocumentEditor({ initial }: { initial: DocumentDetail }) {
  const toast = useToast();
  const { user } = useAuth();
  const location = useLocation();
  const live = useDocument(initial.id, { pollMs: REMOTE_POLL_MS });
  const doc = live.data ?? initial;
  const canEdit = doc.capabilities.edit;

  const { queue, status } = useAutosave(initial, canEdit);
  const [title, setTitle] = useState(initial.title);
  const [shareOpen, setShareOpen] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      Placeholder.configure({ placeholder: 'Start writing…' }),
    ],
    content: initial.content,
    editable: canEdit,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: 'prose',
        'aria-label': 'Document body',
        role: 'textbox',
        'aria-multiline': 'true',
      },
    },
    onUpdate: ({ editor: e }) => queue.schedule({ content: e.getHTML() }),
  });

  // Permissions can change while the doc is open (e.g. owner downgrades you).
  useEffect(() => {
    editor?.setEditable(canEdit, false);
  }, [editor, canEdit]);

  // Adopt other people's saves when we have nothing unsaved locally.
  // With unsaved local edits, the next save will 409 and the user chooses.
  useEffect(() => {
    if (!editor || !live.data) return;
    const remote = live.data;
    if (remote.version <= queue.currentVersion || queue.hasUnsavedChanges) return;
    const { from, to } = editor.state.selection;
    editor.commands.setContent(remote.content, { emitUpdate: false });
    const max = editor.state.doc.content.size;
    editor.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
    if (document.activeElement !== titleRef.current) setTitle(remote.title);
    queue.syncVersion(remote.version);
    const who = remote.updatedBy?.id === user?.id ? 'You (in another tab)' : remote.updatedBy?.name;
    if (who) toast(`${who} updated this document`, 'info');
  }, [live.data, editor, queue, toast, user?.id]);

  // Focus the title when arriving from "New document".
  useEffect(() => {
    if ((location.state as { focusTitle?: boolean } | null)?.focusTitle) titleRef.current?.select();
  }, [location.state]);

  // Ctrl/Cmd+S saves immediately instead of opening the browser's dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void queue.flush();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [queue]);

  async function insertFromFile(file: File) {
    if (!editor) return;
    try {
      const result = await convertFile(file);
      editor.chain().focus().insertContent(result.html).run();
      toast(`Inserted “${file.name}”`, 'success');
      result.warnings.forEach((w) => toast(w, 'info'));
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  async function resolveConflict(strategy: 'overwrite' | 'discard', details: ConflictDetails) {
    if (strategy === 'overwrite') {
      queue.resolveConflict('overwrite', details.currentVersion);
      return;
    }
    const fresh = await live.refetch();
    if (!fresh.data || !editor) return;
    editor.commands.setContent(fresh.data.content, { emitUpdate: false });
    setTitle(fresh.data.title);
    queue.resolveConflict('discard', fresh.data.version);
  }

  function exportAs(kind: 'md' | 'html') {
    if (!editor) return;
    const html = editor.getHTML();
    const name = safeFilename(title);
    if (kind === 'md') downloadText(`${name}.md`, htmlToMarkdown(html), 'text/markdown');
    else
      downloadText(
        `${name}.html`,
        `<!doctype html><meta charset="utf-8"><title>${name}</title>\n${html}`,
        'text/html',
      );
  }

  return (
    <div className="app-shell editor-shell">
      <AppHeader>
        <div className="doc-titlebar">
          <input
            ref={titleRef}
            className="title-input"
            aria-label="Document title"
            value={title}
            maxLength={200}
            readOnly={!canEdit}
            placeholder="Untitled document"
            onChange={(e) => {
              setTitle(e.target.value);
              queue.schedule({ title: e.target.value });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') editor?.commands.focus('start');
            }}
            onBlur={() => void queue.flush()}
          />
          <RoleBadge role={doc.role} />
          <SaveIndicator status={status} readOnly={!canEdit} />
        </div>
      </AppHeader>

      <div className="editor-actions">
        <div className="row">
          <details className="menu">
            <summary className="btn btn-ghost btn-sm">Download</summary>
            <div className="menu-items" role="menu">
              <button role="menuitem" onClick={() => exportAs('md')}>
                Markdown (.md)
              </button>
              <button role="menuitem" onClick={() => exportAs('html')}>
                Web page (.html)
              </button>
            </div>
          </details>
          <button className="btn btn-primary btn-sm" onClick={() => setShareOpen(true)}>
            {doc.capabilities.share ? 'Share' : 'People'}
          </button>
        </div>
      </div>

      {status.kind === 'conflict' && (
        <div className="banner banner-error" role="alert">
          <span>
            <strong>{status.details.updatedBy?.name ?? 'Someone'}</strong> saved a newer version{' '}
            {timeAgo(status.details.updatedAt)}. Your latest edits are not saved yet.
          </span>
          <div className="row">
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => void resolveConflict('discard', status.details)}
            >
              Load their version
            </button>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => void resolveConflict('overwrite', status.details)}
            >
              Keep mine
            </button>
          </div>
        </div>
      )}
      {status.kind === 'error' && (
        <div className="banner banner-error" role="alert">
          <span>Your changes could not be saved: {status.message}</span>
          <button className="btn btn-secondary btn-sm" onClick={() => queue.retry()}>
            Retry
          </button>
        </div>
      )}
      {!canEdit && (
        <div className="banner banner-info">
          You have view-only access. Ask {doc.owner.name} for edit access.
        </div>
      )}

      {editor && canEdit && (
        <div className="toolbar-wrap">
          <EditorToolbar
            editor={editor}
            extra={
              <FilePicker
                onFile={insertFromFile}
                className="tool-btn tool-btn-text"
                title="Insert the contents of a .txt, .md or .docx file at the cursor"
              >
                Insert file
              </FilePicker>
            }
          />
        </div>
      )}

      <main className="page-wrap" onClick={() => canEdit && editor?.commands.focus()}>
        <article className="page" onClick={(e) => e.stopPropagation()}>
          <EditorContent editor={editor} />
        </article>
        <footer className="page-footer muted small">
          {editor && <WordCount editor={editor} />}
          {doc.updatedBy && ` · Last edited by ${doc.updatedBy.name} ${timeAgo(doc.updatedAt)}`}
        </footer>
      </main>

      <ShareDialog doc={doc} open={shareOpen} onClose={() => setShareOpen(false)} />
    </div>
  );
}

function WordCount({ editor }: { editor: Editor }) {
  const words = useEditorState({
    editor,
    // Derived from the document itself: no dependency on extension storage timing.
    selector: ({ editor: e }) => {
      const doc = e.state.doc;
      return doc.textBetween(0, doc.content.size, ' ', ' ').split(/\s+/).filter(Boolean).length;
    },
  });
  return <>{`${words} ${words === 1 ? 'word' : 'words'}`}</>;
}
