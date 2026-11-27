import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ApiError } from './api/client';
import { qk } from './api/hooks';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';
import { ToastProvider } from './components/Toast';
import './styles.css';

const queryClient: QueryClient = new QueryClient({
  // A 401 anywhere means the session expired: drop to the login screen.
  queryCache: new QueryCache({
    onError: (err, query) => {
      if (err instanceof ApiError && err.status === 401 && query.queryKey[0] !== qk.me[0]) {
        queryClient.setQueryData(qk.me, null);
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // Don't retry what will keep failing (401/403/404); do retry blips.
      retry: (count, err) => count < 2 && (!(err instanceof ApiError) || err.retryable),
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
