import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { useCollaborators, useDirectory, useShare, useUnshare } from '../api/hooks';
import type { DocumentDetail, ShareRole } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Avatar } from './Avatar';
import { Modal } from './Modal';
import { RoleBadge } from './RoleBadge';
import { Spinner } from './Spinner';
import { useToast } from './Toast';

export function ShareDialog({
  doc,
  open,
  onClose,
}: {
  doc: DocumentDetail;
  open: boolean;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const canManage = doc.capabilities.share;
  const collaborators = useCollaborators(doc.id, open);
  const directory = useDirectory(open && canManage);
  const share = useShare(doc.id);
  const unshare = useUnshare(doc.id);
  const toast = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ShareRole>('editor');
  const [error, setError] = useState<string | null>(null);

  const existing = new Set(collaborators.data?.map((c) => c.email));
  const suggestions = directory.data?.filter((u) => !existing.has(u.email)) ?? [];

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const { collaborator } = await share.mutateAsync({ email: email.trim(), role });
      toast(`Shared with ${collaborator.name}`, 'success');
      setEmail('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function changeRole(targetEmail: string, next: ShareRole) {
    try {
      await share.mutateAsync({ email: targetEmail, role: next });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  async function remove(userId: string, name: string) {
    const self = userId === user?.id;
    if (self && !window.confirm('Remove your own access to this document?')) return;
    try {
      await unshare.mutateAsync(userId);
      if (self) {
        toast('You left the document', 'success');
        navigate('/');
      } else {
        toast(`Removed ${name}`, 'success');
      }
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }

  return (
    <Modal open={open} title={`Share “${doc.title}”`} onClose={onClose}>
      {canManage ? (
        <form className="share-form" onSubmit={onSubmit}>
          <label className="field grow">
            <span className="sr-only">Email address</span>
            <input
              type="email"
              placeholder="Add people by email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              list="share-suggestions"
              required
              autoFocus
            />
            <datalist id="share-suggestions">
              {suggestions.map((u) => (
                <option key={u.id} value={u.email}>
                  {u.name}
                </option>
              ))}
            </datalist>
          </label>
          <select aria-label="Permission" value={role} onChange={(e) => setRole(e.target.value as ShareRole)}>
            <option value="editor">Can edit</option>
            <option value="viewer">Can view</option>
          </select>
          <button className="btn btn-primary" type="submit" disabled={share.isPending || !email.trim()}>
            Share
          </button>
        </form>
      ) : (
        <p className="muted">Only the owner can change who has access.</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <h3 className="share-subtitle">People with access</h3>
      {collaborators.isPending ? (
        <Spinner />
      ) : collaborators.isError ? (
        <p className="form-error">{errorMessage(collaborators.error)}</p>
      ) : (
        <ul className="collab-list">
          {collaborators.data.map((c) => (
            <li key={c.id} className="collab-row">
              <Avatar name={c.name} />
              <div className="collab-meta">
                <span>
                  {c.name}
                  {c.id === user?.id && <span className="muted"> (you)</span>}
                </span>
                <span className="muted small">{c.email}</span>
              </div>
              {c.role === 'owner' ? (
                <RoleBadge role="owner" />
              ) : canManage ? (
                <div className="row">
                  <select
                    aria-label={`Permission for ${c.name}`}
                    value={c.role}
                    onChange={(e) => void changeRole(c.email, e.target.value as ShareRole)}
                  >
                    <option value="editor">Can edit</option>
                    <option value="viewer">Can view</option>
                  </select>
                  <button className="btn btn-ghost btn-sm" onClick={() => void remove(c.id, c.name)}>
                    Remove
                  </button>
                </div>
              ) : c.id === user?.id ? (
                <div className="row">
                  <RoleBadge role={c.role} />
                  <button className="btn btn-ghost btn-sm" onClick={() => void remove(c.id, c.name)}>
                    Leave
                  </button>
                </div>
              ) : (
                <RoleBadge role={c.role} />
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
