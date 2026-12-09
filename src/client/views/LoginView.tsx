import React, { useState } from 'react';
import { ApiError } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

export function LoginView() {
  const { loginWithCredentials } = useAuth();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
      <div className="hd-card w-full max-w-md p-6 md:p-8 shadow-[var(--shadow-md)]">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--accent)] text-white font-semibold text-base">
            HP
          </div>
          <div>
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">HelpDesk Pro FSM</h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Dreamzcraft Field Service Management • Prototype
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="login-username" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Username or Email
            </label>
            <input
              id="login-username"
              name="login"
              type="text"
              autoComplete="username"
              required
              className="hd-input"
              placeholder="admin@helpdesk.local"
              value={login}
              onChange={e => setLogin(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Password
            </label>
            <div className="flex gap-1.5">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                className="hd-input"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="hd-btn text-xs flex-shrink-0"
                onClick={() => setShowPassword(s => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-[var(--text-danger)] bg-[var(--bg-danger)] px-3 py-2 text-xs text-[var(--text-danger)]">
              {error}
            </div>
          )}

          <button type="submit" className="hd-btn hd-btn-primary w-full" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
