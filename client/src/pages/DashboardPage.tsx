import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { useCreateDocument, useDeleteDocument, useDocuments, useImportDocument } from '../api/hooks';
import type { DocumentSummary } from '../api/types';
import { AppHeader } from '../components/AppHeader';
import { FilePicker } from '../components/FilePicker';
import { RoleBadge } from '../components/RoleBadge';
import { Spinner } from '../components/Spinner';
import { useToast } from '../components/Toast';
import { IMPORT_HINT, timeAgo } from '../lib/format';

type Filter = 'all' | 'owned' | 'shared';

export function DashboardPage() {
  const docs = useDocuments();
  const create = useCreateDocument();
  const importDoc = useImportDocument();
  const navigate = useNavigate();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>('all');

  async function onCreate() {
    try {
      const doc = await create.mutateAsync({});
      navigate(`/d/${doc.id}`, { state: { focusTitle: true } });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  async function onImport(file: File) {
    try {
      const { document, warnings } = await importDoc.mutateAsync(file);
      toast(`Imported “${document.title}”`, 'success');
      warnings.forEach((w) => toast(w, 'info'));
      navigate(`/d/${document.id}`);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  const owned = docs.data?.owned ?? [];
  const shared = docs.data?.shared ?? [];

  return (
    <div className="app-shell">
      <AppHeader />
      <main className="dashboard">
        <div className="dashboard-actions">
          <div>
            <h1>Documents</h1>
            <p className="muted small">Import supports {IMPORT_HINT}.</p>
          </div>
          <div className="row">
            <FilePicker onFile={onImport} disabled={importDoc.isPending}>
              {importDoc.isPending ? 'Importing…' : 'Import file'}
            </FilePicker>
            <button className="btn btn-primary" onClick={onCreate} disabled={create.isPending}>
              + New document
            </button>
          </div>
        </div>

        <div className="tabs" role="tablist" aria-label="Filter documents">
          {(
            [
              ['all', `All (${owned.length + shared.length})`],
              ['owned', `Owned by me (${owned.length})`],
              ['shared', `Shared with me (${shared.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={filter === key}
              className={`tab ${filter === key ? 'active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {docs.isPending ? (
          <Spinner label="Loading documents" />
        ) : docs.isError ? (
          <div className="empty-state" role="alert">
            <p>Couldn’t load your documents: {errorMessage(docs.error)}</p>
            <button className="btn btn-secondary" onClick={() => void docs.refetch()}>
              Try again
            </button>
          </div>
        ) : (
          <>
            {filter !== 'shared' && (
              <DocSection
                title="Owned by me"
                docs={owned}
                empty="You haven’t created any documents yet. Start a new one or import a file."
              />
            )}
            {filter !== 'owned' && (
              <DocSection
                title="Shared with me"
                docs={shared}
                empty="Nothing has been shared with you yet."
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}

function DocSection({ title, docs, empty }: { title: string; docs: DocumentSummary[]; empty: string }) {
  return (
    <section className="doc-section" aria-label={title}>
      <h2>{title}</h2>
      {docs.length === 0 ? (
        <p className="muted empty-inline">{empty}</p>
      ) : (
        <ul className="doc-grid">
          {docs.map((d) => (
            <DocCard key={d.id} doc={d} />
          ))}
        </ul>
      )}
    </section>
  );
}

function DocCard({ doc }: { doc: DocumentSummary }) {
  const del = useDeleteDocument();
  const toast = useToast();

  async function onDelete() {
    if (!window.confirm(`Delete “${doc.title}”? Collaborators will lose access too.`)) return;
    try {
      await del.mutateAsync(doc.id);
      toast('Document deleted', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  return (
    <li className="doc-card" data-testid="doc-card">
      <Link to={`/d/${doc.id}`} className="doc-card-link">
        <div className="doc-card-preview" aria-hidden>
          {doc.snippet || <span className="muted">Empty document</span>}
        </div>
        <div className="doc-card-body">
          <h3 className="doc-card-title">{doc.title}</h3>
          <div className="doc-card-meta">
            <RoleBadge role={doc.role} />
            <span className="muted small">
              {doc.role === 'owner' ? '' : `${doc.owner.name} · `}
              Edited {timeAgo(doc.updatedAt)}
            </span>
          </div>
        </div>
      </Link>
      {doc.role === 'owner' && (
        <button
          className="icon-btn doc-card-delete"
          aria-label={`Delete ${doc.title}`}
          title="Delete"
          onClick={onDelete}
          disabled={del.isPending}
        >
          🗑
        </button>
      )}
    </li>
  );
}
