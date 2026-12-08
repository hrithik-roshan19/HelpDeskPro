import React, { useState } from 'react';
import { ApiError } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

export function LoginView() {
  const { loginWithCredentials } = useAuth();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!login.trim() || !password) {
      setError('Enter both login and password.');
      return;
    }
    setSubmitting(true);
    try {
      await loginWithCredentials(login.trim(), password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-tertiary)] p-4">
      <div className="hd-card w-full max-w-md p-6 md:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent)] text-white font-semibold">
            HP
          </div>
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">HelpDesk Pro</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Sign in with your branch-scoped service account
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-username" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Username or Email
            </label>
            <input
              id="login-username"
              type="text"
              autoComplete="username"
              className="hd-input"
              value={login}
              onChange={e => setLogin(e.target.value)}
              placeholder="e.g. admin.b1"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              className="hd-input"
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-[var(--bg-danger)] px-3 py-2 text-xs text-[var(--text-danger)]">
              {error}
            </div>
          )}

          <button type="submit" disabled={submitting} className="hd-btn hd-btn-primary w-full py-2.5">
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
