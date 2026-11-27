import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Avatar } from './Avatar';

export function AppHeader({ children }: { children?: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="app-header">
      <Link to="/" className="brand" aria-label="Ajaia Docs home">
        <span className="brand-mark" aria-hidden>
          A
        </span>
        <span className="brand-name">Ajaia Docs</span>
      </Link>
      <div className="app-header-center">{children}</div>
      {user && (
        <div className="user-menu">
          <Avatar name={user.name} />
          <div className="user-meta">
            <span className="user-name">{user.name}</span>
            <span className="user-email">{user.email}</span>
          </div>
          <button
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              await logout();
              navigate('/login', { replace: true });
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </header>
  );
}
