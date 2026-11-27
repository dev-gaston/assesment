import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import type { Collaborator, DocumentDetail, DocumentList, ImportResult, ShareRole, User } from './types';

/** Centralised query keys so invalidation never drifts from the reads. */
export const qk = {
  me: ['me'] as const,
  documents: ['documents'] as const,
  document: (id: string) => ['documents', id] as const,
  collaborators: (id: string) => ['documents', id, 'collaborators'] as const,
  users: ['users'] as const,
};

export function useDocuments() {
  return useQuery({
    queryKey: qk.documents,
    queryFn: () => api.get<DocumentList>('/documents'),
  });
}

export function useDocument(id: string, opts: { pollMs?: number } = {}) {
  return useQuery({
    queryKey: qk.document(id),
    queryFn: async () => (await api.get<{ document: DocumentDetail }>(`/documents/${id}`)).document,
    refetchInterval: opts.pollMs,
    refetchIntervalInBackground: false,
  });
}

export function useCreateDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { title?: string; content?: string } = {}) =>
      (await api.post<{ document: DocumentDetail }>('/documents', input)).document,
    onSuccess: (doc) => {
      qc.setQueryData(qk.document(doc.id), doc);
      void qc.invalidateQueries({ queryKey: qk.documents, exact: true });
    },
  });
}

export function useImportDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return api.post<{ document: DocumentDetail; warnings: string[] }>('/documents/import', form);
    },
    onSuccess: ({ document }) => {
      qc.setQueryData(qk.document(document.id), document);
      void qc.invalidateQueries({ queryKey: qk.documents, exact: true });
    },
  });
}

export async function convertFile(file: File): Promise<ImportResult> {
  const form = new FormData();
  form.append('file', file);
  return api.post<ImportResult>('/imports/convert', form);
}

export function useDeleteDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/documents/${id}`),
    onSuccess: (_v, id) => {
      qc.removeQueries({ queryKey: qk.document(id) });
      void qc.invalidateQueries({ queryKey: qk.documents, exact: true });
    },
  });
}

export function useCollaborators(id: string, enabled = true) {
  return useQuery({
    queryKey: qk.collaborators(id),
    queryFn: async () =>
      (await api.get<{ collaborators: Collaborator[] }>(`/documents/${id}/collaborators`)).collaborators,
    enabled,
  });
}

export function useShare(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; role: ShareRole }) =>
      api.post<{ collaborator: Collaborator }>(`/documents/${id}/collaborators`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.collaborators(id) }),
  });
}

export function useUnshare(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.delete(`/documents/${id}/collaborators/${userId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.collaborators(id) }),
  });
}

export function useDirectory(enabled: boolean) {
  return useQuery({
    queryKey: qk.users,
    queryFn: async () => (await api.get<{ users: User[] }>('/users')).users,
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}
