import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Avatar } from '../components/Avatar';

const DEMO_ACCOUNTS = [
  { name: 'Alice Johnson', email: 'alice@ajaia.dev', blurb: 'Owns the shared “Welcome” doc' },
  { name: 'Bob Martinez', email: 'bob@ajaia.dev', blurb: 'Editor on Alice’s doc' },
  { name: 'Carol Chen', email: 'carol@ajaia.dev', blurb: 'Viewer on Alice’s doc' },
];
const DEMO_PASSWORD = 'password123';

export function LoginPage() {
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = (location.state as { from?: string } | null)?.from ?? '/';

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={redirectTo} replace />;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(() => (mode === 'login' ? login(email, password) : register({ email, name, password })));
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="brand brand-lg">
          <span className="brand-mark" aria-hidden>
            A
          </span>
          <span className="brand-name">Ajaia Docs</span>
        </div>
        <p className="muted">Write, format and share documents with your team.</p>

        <form onSubmit={onSubmit} className="stack" noValidate={false}>
          <h1 className="auth-title">{mode === 'login' ? 'Sign in' : 'Create an account'}</h1>
          {mode === 'register' && (
            <label className="field">
              <span>Name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={80}
                autoComplete="name"
              />
            </label>
          )}
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === 'register' ? 8 : 1}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
          <button
            type="button"
            className="btn btn-link"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError(null);
            }}
          >
            {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
          </button>
        </form>
      </section>

      <section className="auth-card demo-card" aria-labelledby="demo-heading">
        <h2 id="demo-heading">Demo accounts</h2>
        <p className="muted">
          One click signs you in. Every account uses password <code>{DEMO_PASSWORD}</code>. To try sharing,
          open the app in a second browser or private window as another user.
        </p>
        <ul className="demo-list">
          {DEMO_ACCOUNTS.map((a) => (
            <li key={a.email}>
              <button
                className="demo-account"
                disabled={busy}
                onClick={() => void run(() => login(a.email, DEMO_PASSWORD))}
              >
                <Avatar name={a.name} size={36} />
                <span className="demo-meta">
                  <strong>{a.name}</strong>
                  <span className="muted">{a.email}</span>
                  <span className="muted small">{a.blurb}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
