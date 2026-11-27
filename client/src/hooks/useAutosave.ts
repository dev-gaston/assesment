import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { qk } from '../api/hooks';
import type { DocumentDetail, DocumentMeta } from '../api/types';
import { SaveQueue, type SaveStatus } from '../lib/saveQueue';

/**
 * Binds a SaveQueue to one document for the lifetime of the editor.
 * Successful saves are written into the query cache so the dashboard and any
 * later visit see fresh data without refetching.
 */
export function useAutosave(doc: DocumentDetail, enabled: boolean) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<SaveStatus>({ kind: 'saved', at: null });
  const queueRef = useRef<SaveQueue | null>(null);

  if (queueRef.current === null) {
    queueRef.current = new SaveQueue({
      initialVersion: doc.version,
      onStatus: setStatus,
      save: async (patch, baseVersion) => {
        const { document: meta } = await api.patch<{ document: DocumentMeta }>(`/documents/${doc.id}`, {
          ...patch,
          baseVersion,
        });
        // The server doesn't echo the body back; merge in what we just sent.
        qc.setQueryData<DocumentDetail>(qk.document(doc.id), (prev) => ({
          ...meta,
          content: patch.content ?? prev?.content ?? '',
        }));
        void qc.invalidateQueries({ queryKey: qk.documents, exact: true });
        return meta;
      },
    });
  }
  const queue = queueRef.current;

  useEffect(() => {
    if (!enabled) return;
    // Warn before closing the tab with unsaved edits; flush on hide (mobile, tab switch).
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (queue.hasUnsavedChanges) {
        void queue.flush();
        e.preventDefault();
      }
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') void queue.flush();
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [enabled, queue]);

  // Leaving the editor inside the SPA: send whatever is pending. The queue is
  // deliberately not disposed: StrictMode replays this cleanup on mount, and a
  // save that is still retrying should keep going after navigation, not be lost.
  useEffect(() => () => void queue.flush(), [queue]);

  return { queue, status };
}
