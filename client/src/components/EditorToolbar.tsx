import { useEditorState, type Editor } from '@tiptap/react';
import type { ReactNode } from 'react';

type Block = 'paragraph' | 'h1' | 'h2' | 'h3';

function ToolButton({
  label,
  shortcut,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`tool-btn ${active ? 'active' : ''}`}
      aria-label={label}
      aria-pressed={active}
      title={shortcut ? `${label} (${shortcut})` : label}
      disabled={disabled}
      // Keep the editor's selection: don't steal focus on mousedown.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl+';

export function EditorToolbar({ editor, extra }: { editor: Editor; extra?: ReactNode }) {
  // Subscribe to just the bits the toolbar renders, not every transaction.
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      code: e.isActive('codeBlock'),
      link: e.isActive('link'),
      block: (e.isActive('heading', { level: 1 })
        ? 'h1'
        : e.isActive('heading', { level: 2 })
          ? 'h2'
          : e.isActive('heading', { level: 3 })
            ? 'h3'
            : 'paragraph') as Block,
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });

  const chain = () => editor.chain().focus();

  function setBlock(block: Block) {
    if (block === 'paragraph') chain().setParagraph().run();
    else
      chain()
        .setHeading({ level: Number(block.slice(1)) as 1 | 2 | 3 })
        .run();
  }

  function toggleLink() {
    if (s.link) {
      chain().extendMarkRange('link').unsetLink().run();
      return;
    }
    const raw = window.prompt('Link URL', 'https://');
    if (!raw) return;
    const href = /^(https?:|mailto:)/i.test(raw) ? raw : `https://${raw}`;
    try {
      new URL(href);
    } catch {
      window.alert('That does not look like a valid URL.');
      return;
    }
    chain().extendMarkRange('link').setLink({ href }).run();
  }

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting">
      <ToolButton
        label="Undo"
        shortcut={`${mod}Z`}
        disabled={!s.canUndo}
        onClick={() => chain().undo().run()}
      >
        ↶
      </ToolButton>
      <ToolButton
        label="Redo"
        shortcut={`${mod}Shift+Z`}
        disabled={!s.canRedo}
        onClick={() => chain().redo().run()}
      >
        ↷
      </ToolButton>
      <span className="toolbar-sep" />
      <select
        className="block-select"
        aria-label="Text style"
        value={s.block}
        onChange={(e) => setBlock(e.target.value as Block)}
      >
        <option value="paragraph">Normal text</option>
        <option value="h1">Heading 1</option>
        <option value="h2">Heading 2</option>
        <option value="h3">Heading 3</option>
      </select>
      <span className="toolbar-sep" />
      <ToolButton
        label="Bold"
        shortcut={`${mod}B`}
        active={s.bold}
        onClick={() => chain().toggleBold().run()}
      >
        <b>B</b>
      </ToolButton>
      <ToolButton
        label="Italic"
        shortcut={`${mod}I`}
        active={s.italic}
        onClick={() => chain().toggleItalic().run()}
      >
        <i>I</i>
      </ToolButton>
      <ToolButton
        label="Underline"
        shortcut={`${mod}U`}
        active={s.underline}
        onClick={() => chain().toggleUnderline().run()}
      >
        <u>U</u>
      </ToolButton>
      <ToolButton
        label="Strikethrough"
        shortcut={`${mod}Shift+S`}
        active={s.strike}
        onClick={() => chain().toggleStrike().run()}
      >
        <s>S</s>
      </ToolButton>
      <ToolButton label="Link" shortcut={`${mod}K`} active={s.link} onClick={toggleLink}>
        🔗
      </ToolButton>
      <span className="toolbar-sep" />
      <ToolButton
        label="Bulleted list"
        shortcut={`${mod}Shift+8`}
        active={s.bullet}
        onClick={() => chain().toggleBulletList().run()}
      >
        •≡
      </ToolButton>
      <ToolButton
        label="Numbered list"
        shortcut={`${mod}Shift+7`}
        active={s.ordered}
        onClick={() => chain().toggleOrderedList().run()}
      >
        1.≡
      </ToolButton>
      <ToolButton label="Quote" active={s.quote} onClick={() => chain().toggleBlockquote().run()}>
        ❝
      </ToolButton>
      <ToolButton label="Code block" active={s.code} onClick={() => chain().toggleCodeBlock().run()}>
        {'</>'}
      </ToolButton>
      <ToolButton label="Divider" onClick={() => chain().setHorizontalRule().run()}>
        ―
      </ToolButton>
      {extra && (
        <>
          <span className="toolbar-sep" />
          {extra}
        </>
      )}
    </div>
  );
}
