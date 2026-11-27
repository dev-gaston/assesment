import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { api } from '../api/client';
import { qk } from '../api/hooks';
import type { User } from '../api/types';

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (input: { email: string; name: string; password: string }) => Promise<User>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();

  const me = useQuery({
    queryKey: qk.me,
    queryFn: async () => (await api.get<{ user: User | null }>('/auth/me')).user,
    staleTime: Infinity,
  });

  /**
   * Swap the signed-in identity. Every cached query except `me` is removed so
   * one user's documents never flash for another. `qc.clear()` is NOT used: it
   * would also detach this provider's own `me` observer, and the new identity
   * would never reach the UI.
   */
  const setIdentity = useCallback(
    (user: User | null) => {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== qk.me[0] });
      qc.setQueryData(qk.me, user);
      return user;
    },
    [qc],
  );
  const signIn = useCallback((user: User) => setIdentity(user)!, [setIdentity]);

  const login = useCallback(
    async (email: string, password: string) =>
      signIn((await api.post<{ user: User }>('/auth/login', { email, password })).user),
    [signIn],
  );

  const register = useCallback(
    async (input: { email: string; name: string; password: string }) =>
      signIn((await api.post<{ user: User }>('/auth/register', input)).user),
    [signIn],
  );

  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => undefined);
    setIdentity(null);
  }, [setIdentity]);

  const value = useMemo<AuthState>(
    () => ({ user: me.data ?? null, loading: me.isPending, login, register, logout }),
    [me.data, me.isPending, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
