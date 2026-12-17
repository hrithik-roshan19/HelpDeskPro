import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError, apiFetch, type RequestContext } from './api.ts';
import type { AuthUser, BranchSummary } from './types.ts';

const TOKEN_STORAGE_KEY = 'helpdesk_auth_token';
const BRANCH_STORAGE_KEY = 'helpdesk_active_branch';

export type ToastItem = {
  id: number;
  message: string;
  tone: 'ok' | 'warn' | 'err';
};

type AuthContextValue = {
  token: string | null;
  user: AuthUser | null;
  branchId: string | null;
  activeBranch: BranchSummary | null;
  booting: boolean;
  bootError: string | null;
  retryAuth: () => void;
  reqCtx: RequestContext;
  loginWithCredentials: (login: string, password: string, rememberMe?: boolean) => Promise<void>;
  updateSessionToken: (token: string) => void;
  logout: () => void;
  setBranchId: (id: string) => void;
  can: (permission: string) => boolean;
  notify: (message: string, tone?: 'ok' | 'warn' | 'err') => void;
  toasts: ToastItem[];
};

const AuthContext = createContext<AuthContextValue | null>(null);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => (sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? localStorage.getItem(TOKEN_STORAGE_KEY)));
  const [branchId, setBranchIdState] = useState<string | null>(() => localStorage.getItem(BRANCH_STORAGE_KEY));
  const [user, setUser] = useState<AuthUser | null>(null);
  const [booting, setBooting] = useState<boolean>(Boolean((sessionStorage.getItem(TOKEN_STORAGE_KEY) ?? localStorage.getItem(TOKEN_STORAGE_KEY))));
  const [bootError, setBootError] = useState<string | null>(null);
  const [authAttempt, setAuthAttempt] = useState<number>(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const retryAuth = useCallback(() => {
    setBootError(null);
    setAuthAttempt(n => n + 1);
  }, []);

  const notify = useCallback((message: string, tone: 'ok' | 'warn' | 'err' = 'ok') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts(prev => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4200);
  }, []);

  const logout = useCallback(() => {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(BRANCH_STORAGE_KEY);
    setToken(null);
    setUser(null);
    setBranchIdState(null);
    queryClient.clear();
  }, []);

  const syncUserFromMe = useCallback(
    async (tok: string) => {
      const me = await apiFetch<
        { success: boolean; user?: AuthUser } & Partial<AuthUser>
      >({ token: tok, branchId: null, onUnauthorized: logout }, '/api/auth/me');
      const resolved: AuthUser = me.user ?? {
        ...me,
        userId: me.userId ?? '',
        login: me.login ?? '',
        fullName: me.fullName,
        grants: me.grants ?? [],
      };
      if (!resolved.userId) {
        throw new Error('Malformed session response');
      }
      setUser(resolved);
      setBranchIdState(prev => {
        const grants = resolved.grants;
        if (prev && grants.some(g => g.branchId === prev)) return prev;
        const first = grants[0]?.branchId ?? null;
        if (first) localStorage.setItem(BRANCH_STORAGE_KEY, first);
        return first;
      });
    },
    [logout],
  );

  useEffect(() => {
    if (!token || user) {
      setBooting(false);
      return;
    }
    let cancelled = false;
    setBooting(true);
    setBootError(null);
    syncUserFromMe(token)
      .catch(err => {
        if (cancelled) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          logout();
        } else {
          setBootError(err instanceof Error ? err.message : 'Unable to reach HelpDesk Pro backend');
        }
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, user, authAttempt, syncUserFromMe, logout]);

  const loginWithCredentials = useCallback(
    async (login: string, password: string, rememberMe = false) => {
      const data = await apiFetch<{ success: boolean; token: string; user: AuthUser }>(
        { token: null, branchId: null },
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ login, password, rememberMe }),
        },
      );
      (rememberMe ? sessionStorage : localStorage).removeItem(TOKEN_STORAGE_KEY);
      (rememberMe ? localStorage : sessionStorage).setItem(TOKEN_STORAGE_KEY, data.token);
      const defaultBranch = data.user.grants[0]?.branchId ?? null;
      if (defaultBranch) localStorage.setItem(BRANCH_STORAGE_KEY, defaultBranch);
      setToken(data.token);
      setUser(data.user);
      setBranchIdState(defaultBranch);
      queryClient.clear();
    },
    [],
  );

  const updateSessionToken = useCallback((newToken: string) => {
    (sessionStorage.getItem(TOKEN_STORAGE_KEY) ? sessionStorage : localStorage).setItem(TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
    setUser(prev => (prev ? { ...prev, mustChangePassword: false } : prev));
  }, []);

  const setBranchId = useCallback((id: string) => {
    localStorage.setItem(BRANCH_STORAGE_KEY, id);
    setBranchIdState(id);
    queryClient.invalidateQueries();
  }, []);

  const activeBranch = useMemo(
    () => user?.grants.find(g => g.branchId === branchId) ?? user?.grants[0] ?? null,
    [user, branchId],
  );

  const can = useCallback(
    (permission: string) => {
      if (!activeBranch) return false;
      return activeBranch.permissions.includes('*') || activeBranch.permissions.includes(permission);
    },
    [activeBranch],
  );

  const reqCtx = useMemo<RequestContext>(
    () => ({ token, branchId: activeBranch?.branchId ?? branchId, onUnauthorized: logout }),
    [token, activeBranch, branchId, logout],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider
        value={{
          token,
          user,
          branchId: activeBranch?.branchId ?? branchId,
          activeBranch,
          booting,
          bootError,
          retryAuth,
          reqCtx,
          loginWithCredentials,
          updateSessionToken,
          logout: () => {
            if (token) void apiFetch({ token, branchId: null }, '/api/auth/logout', { method: 'POST', body: '{}' }).catch(() => {});
            logout();
          },
          setBranchId,
          can,
          notify,
          toasts,
        }}
      >
        {children}
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
