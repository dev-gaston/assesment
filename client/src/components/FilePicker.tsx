import { useRef, type ReactNode } from 'react';
import { IMPORT_ACCEPT, validateImportFile } from '../lib/format';
import { useToast } from './Toast';

/**
 * Button that opens a file chooser and hands a *validated* file to `onFile`.
 * Validation here is for fast feedback only; the server re-validates.
 */
export function FilePicker({
  onFile,
  disabled,
  className = 'btn btn-secondary',
  children,
  title,
}: {
  onFile: (file: File) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
  title?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();

  return (
    <>
      <button
        type="button"
        className={className}
        disabled={disabled}
        title={title}
        onClick={() => input.current?.click()}
      >
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept={IMPORT_ACCEPT}
        hidden
        data-testid="file-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // allow re-selecting the same file
          if (!file) return;
          const problem = validateImportFile(file);
          if (problem) toast(problem, 'error');
          else onFile(file);
        }}
      />
    </>
  );
}
