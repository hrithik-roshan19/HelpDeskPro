import React, { useEffect, useState } from 'react';
import { Headset, ArrowRight, CheckCircle2, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, ClipboardList, Truck, FileCheck2 } from 'lucide-react';
import '../styles/login.css';
import { ApiError, apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { FormLabel } from '../components/ui/Primitives.tsx';

type PublicBranding = {
  appName: string;
  companyName: string;
  shortName: string;
  primaryColor: string;
  logo: string | null;
  email?: string;
  logoDark: string | null;
};

const FALLBACK_BRANDING: PublicBranding = {
  appName: 'HelpDesk Pro',
  companyName: 'Dreamzcraft Infomatics Pvt. Ltd.',
  shortName: 'Dreamzcraft',
  primaryColor: '#0f6e56',
  logo: null,
  logoDark: null,
};

function Identity({ brand, hero = false }: { brand: PublicBranding; hero?: boolean }) {
  const [failed, setFailed] = useState(false);
  const src = hero ? brand.logoDark : brand.logo ?? brand.logoDark;
  return <div className="identity">
    {src && !failed ? <picture>
      {!hero && brand.logoDark && <source media="(prefers-color-scheme: dark)" srcSet={brand.logoDark} />}
      <img src={src} alt={brand.companyName} onLoad={e => { if (e.currentTarget.naturalWidth < 8) setFailed(true); }} onError={() => setFailed(true)} />
    </picture> : <span><Headset size={25} /></span>}
    {hero ? brand.appName : brand.shortName || brand.companyName}
  </div>;
}

export function LoginView() {
  const { loginWithCredentials } = useAuth();
  const [branding, setBranding] = useState<PublicBranding>(FALLBACK_BRANDING);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);
  const [forgotSubmitting, setForgotSubmitting] = useState(false);

  useEffect(() => {
    fetch('/api/public/branding')
      .then(r => (r.ok ? r.json() : null))
      .then((data: PublicBranding | null) => {
        if (data?.appName) setBranding(data);
      })
      .catch(() => {});
  }, []);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!login.trim() || !password) {
      setError('Enter both official email/username and password.');
      return;
    }
    setSubmitting(true);
    try {
      await loginWithCredentials(login.trim(), password, rememberMe);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotSubmitting(true);
    setForgotMessage(null);
    try {
      const res = await apiFetch<{ message: string }>(
        { token: null, branchId: null },
        '/api/auth/forgot-password',
        { method: 'POST', body: JSON.stringify({ email: forgotEmail.trim() }) },
      );
      setForgotMessage(res.message);
    } catch (err) {
      setForgotMessage(err instanceof ApiError ? err.message : 'Unable to process request.');
    } finally {
      setForgotSubmitting(false);
    }
  };

  const color = branding.primaryColor;
  const rgb = /^#[\da-f]{6}$/i.test(color) ? color.slice(1).match(/../g)! : [];
  const luminance = rgb.reduce((sum, hex, i) => {
    const c = parseInt(hex, 16) / 255;
    return sum + [0.2126, 0.7152, 0.0722][i]! * (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  }, 0);
  const accent = rgb.length && luminance < .18 ? color : '#0f6e56';
  return <main className="signin" style={{ '--brand': accent } as React.CSSProperties}>
    <section className="scene">
      <img className="scene-photo" src="/images/login-background.jpg" alt="" fetchPriority="high" />
      <Identity brand={branding} hero />
      <div className="story">
        <h1>Service excellence.<br/><em>Simplified.</em></h1>
        <p>Manage customer support, field operations and service delivery from one intelligent workspace.</p>
        <div className="features"><span><ClipboardList/>Tickets</span><span><Truck/>Field service</span><span><FileCheck2/>Reports</span></div>
      </div>
      <small>© {new Date().getFullYear()} {branding.companyName}</small>
    </section>
    <section className="access">
      <div className="credentials">
        <Identity brand={branding}/>
        <h2>{forgotOpen ? 'Password recovery' : 'Welcome back'}</h2>
        <p>{forgotOpen ? 'Enter your work email or username to request help.' : <>Sign in to your {branding.appName} workspace.</>}</p>
        {forgotOpen ? <form onSubmit={handleForgotSubmit}>
          <FormLabel htmlFor="forgot-email" required>Official email or username</FormLabel>
          <div className="entry"><Mail/><input id="forgot-email" autoComplete="username" required value={forgotEmail} onChange={e => setForgotEmail(e.target.value)}/></div>
          {forgotMessage && <p role="status">{forgotMessage}</p>}
          <button className="primary" disabled={forgotSubmitting}>Request password reset</button>
          <button className="link" type="button" onClick={() => setForgotOpen(false)}>Back to Sign In</button>
        </form> : <form onSubmit={onSubmit}>
          <FormLabel htmlFor="login-username" required>Official email or username</FormLabel>
          <div className="entry"><Mail/><input id="login-username" name="username" autoComplete="username" autoCapitalize="none" required placeholder="you@company.com" value={login} onChange={e => setLogin(e.target.value)}/></div>
          <FormLabel htmlFor="login-password" required>Password</FormLabel>
          <div className="entry"><LockKeyhole/><input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required placeholder="Enter your password" value={password} onChange={e => setPassword(e.target.value)}/>
            <button type="button" onClick={() => setShowPassword(v => !v)}>{showPassword ? <EyeOff/> : <Eye/>}<span className="sr-only">{showPassword ? 'Hide' : 'Show'} password</span></button>
          </div>
          <div className="options">
            <label><input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)}/>Remember me</label>
            <button type="button" className="link" onClick={() => { setForgotEmail(login); setForgotOpen(true); setForgotMessage(null); }}>Forgot password?</button>
          </div>
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="primary" disabled={submitting}>{submitting ? 'Signing in…' : 'Sign In'}<ArrowRight/></button>
        </form>}
        <p className="assist">Need access? {branding.email ? <a className="link" href={'mailto:' + branding.email}>Contact {branding.shortName}</a> : 'Contact your administrator.'}</p>
      </div>
      <small><ShieldCheck size={16}/> Secure employee access</small>
    </section>
  </main>;
}

export function TokenActionView(props: { mode: 'activate' | 'reset'; token: string }) {
  const [info, setInfo] = useState<{ valid: boolean; login: string; fullName: string | null } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const kind = props.mode === 'reset' ? 'password_reset' : 'invite';
    apiFetch<{ valid: boolean; login: string; fullName: string | null }>(
      { token: null, branchId: null },
      `/api/auth/token-info?token=${encodeURIComponent(props.token)}&kind=${kind}`,
    )
      .then(setInfo)
      .catch(e => setLoadError(e instanceof ApiError ? e.message : 'Invalid or expired link.'));
  }, [props.mode, props.token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (password !== confirmPassword) {
      setErr('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = props.mode === 'reset' ? '/api/auth/reset-password' : '/api/auth/activate';
      await apiFetch(
        { token: null, branchId: null },
        endpoint,
        { method: 'POST', body: JSON.stringify({ token: props.token, password, confirmPassword }) },
      );
      setDone(true);
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Unable to complete request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-tertiary)] p-4">
      <div className="hd-card w-full max-w-md p-6 space-y-4">
        <h1 className="text-lg font-bold text-[#0f6e56]">
          {props.mode === 'reset' ? 'Reset Account Password' : 'Activate Employee Account'}
        </h1>

        {loadError && (
          <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-700">
            {loadError}
          </div>
        )}

        {done ? (
          <div className="space-y-3 text-xs">
            <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-emerald-900">
              <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
              <span>
                {props.mode === 'reset'
                  ? 'Your password has been reset and previous sessions revoked.'
                  : 'Your account is now active. You can sign in.'}
              </span>
            </div>
            <a href="/" className="hd-btn hd-btn-primary inline-flex justify-center text-xs">
              Proceed to Sign In
            </a>
          </div>
        ) : info && (
          <form onSubmit={handleSubmit} className="space-y-3 text-xs">
            <div className="rounded-lg bg-[var(--bg-secondary)] p-3">
              <div><strong>Employee:</strong> {info.fullName || info.login}</div>
              <div><strong>Login:</strong> <span className="mono">{info.login}</span></div>
            </div>
            <FieldBlock label="New Password" id="tok-pwd" value={password} onChange={setPassword} />
            <FieldBlock label="Confirm Password" id="tok-cpwd" value={confirmPassword} onChange={setConfirmPassword} />
            <div className="text-[11px] text-[var(--text-secondary)]">
              Minimum 8 characters with at least one letter and one number.
            </div>
            {err && (
              <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-2.5 text-xs text-red-700">
                {err}
              </div>
            )}
            <button type="submit" disabled={submitting} className="hd-btn hd-btn-primary w-full justify-center text-xs">
              {submitting ? 'Saving...' : props.mode === 'reset' ? 'Reset Password' : 'Activate Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function FieldBlock(props: { label: string; id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <FormLabel htmlFor={props.id} required>{props.label}</FormLabel>
      <input
        autoComplete="new-password"
        id={props.id}
        type="password"
        required
        minLength={8}
        className="hd-input"
        value={props.value}
        onChange={e => props.onChange(e.target.value)}
      />
    </div>
  );
}
