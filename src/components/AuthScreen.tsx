import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, LogIn, UserPlus, Palette, Sun, Moon, ShieldCheck, BookOpen, KeyRound, ArrowLeft } from 'lucide-react';
import { UserAccount } from '../types';
import { BrandLogo } from './BrandLogo';

interface AuthScreenProps {
  themeMode: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenTheme: () => void;
  onOpenSetupGuide?: () => void;
  onAuthenticated: (user: UserAccount) => void;
  onNotify: (type: 'info' | 'success' | 'error', msg: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  themeMode,
  onToggleTheme,
  onOpenTheme,
  onOpenSetupGuide,
  onAuthenticated,
  onNotify,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [totpCode, setTotpCode] = useState('');
  const [needs2fa, setNeeds2fa] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [busy, setBusy] = useState(false);

  // Password Recovery state
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetCode, setResetCode] = useState('');
  const [resetClear2fa, setResetClear2fa] = useState(false);
  const [recoveryHintPath, setRecoveryHintPath] = useState('');

  useEffect(() => {
    fetch('/api/quickstart/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((st) => {
        if (st && st.has_admin === false) {
          setHasAdmin(false);
          setMode('register');
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setBusy(true);
    try {
      if (mode === 'login') {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: username.trim(),
            password,
            remember_me: rememberMe,
            totp_code: needs2fa ? totpCode.trim() : undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.requires_2fa) {
            setNeeds2fa(true);
          }
          setError(data.error || 'Unable to sign in.');
          return;
        }
        onNotify('success', `Signed in as ${data.user.display_name}.`);
        onAuthenticated(data.user);
      } else if (mode === 'register') {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: username.trim(),
            display_name: displayName.trim() || undefined,
            email: email.trim() || undefined,
            password,
            password2,
            remember_me: true,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error || 'Registration failed.');
          return;
        }
        onNotify('success', `Account created (${data.user.role} role). Signed in as ${data.user.username}.`);
        onAuthenticated(data.user);
      } else if (resetStep === 'request') {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: username.trim() }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error || 'Unable to start password reset.');
          return;
        }
        if (data.recovery_file_hint) {
          setRecoveryHintPath(String(data.recovery_file_hint));
        }
        setInfoMessage(
          data.message ||
            'If that account exists, check your email or server logs (RECOVERY_CODE.txt) for your 15-minute recovery code.'
        );
        setResetStep('confirm');
      } else {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: username.trim(),
            code: resetCode.trim(),
            new_password: password,
            confirm_password: password2,
            clear_2fa: resetClear2fa,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data.error || 'Unable to reset password.');
          return;
        }
        onNotify('success', data.message || 'Password updated. Sign in with your new password.');
        setMode('login');
        setResetStep('request');
        setResetCode('');
        setResetClear2fa(false);
        setPassword('');
        setPassword2('');
        setNeeds2fa(false);
        setTotpCode('');
        setInfoMessage(data.message || 'Password updated. Sign in below.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--mg-bg)', color: 'var(--mg-text)' }}
    >
      <header
        className="flex items-center justify-between gap-4 px-6 py-4 border-b"
        style={{ borderColor: 'var(--mg-border)', backgroundColor: 'var(--mg-sidebar)' }}
      >
        <div className="inline-flex items-center gap-2.5 whitespace-nowrap">
          <BrandLogo className="w-7 h-7 shrink-0" />
          <span
            className="font-display text-xl font-bold tracking-tight bg-clip-text text-transparent"
            style={{ backgroundImage: 'linear-gradient(135deg, #a0b4ff 0%, #5b7cfa 100%)' }}
          >
            MediaGrabber
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenTheme}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0"
            style={{
              backgroundColor: 'var(--mg-card)',
              borderColor: 'var(--mg-border)',
              color: 'var(--mg-text)',
            }}
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Theme Editor</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0"
            style={{
              backgroundColor: 'var(--mg-card)',
              borderColor: 'var(--mg-border)',
              color: 'var(--mg-text)',
            }}
          >
            {themeMode === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" />
                <span>Dark</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-5">
        <div
          className="w-full max-w-md rounded-xl border p-6 flex flex-col gap-5"
          style={{ backgroundColor: 'var(--mg-card)', borderColor: 'var(--mg-border)' }}
        >
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-lg font-semibold">
              {mode === 'login'
                ? 'Sign in to MediaGrabber'
                : mode === 'reset'
                ? 'Reset Account Password'
                : !hasAdmin
                ? 'Create Administrator Account'
                : 'Create a MediaGrabber Account'}
            </h1>
            <p className="text-xs" style={{ color: 'var(--mg-muted)' }}>
              {mode === 'login'
                ? 'Enter your credentials to access your download queue and library.'
                : mode === 'reset'
                ? 'Recover any administrator or standard user account using a recovery code.'
                : !hasAdmin
                ? 'First-run setup: the first account created will be your server Administrator.'
                : 'New accounts are created with the standard "user" role by default.'}
            </p>
          </div>

          {!hasAdmin && onOpenSetupGuide && mode !== 'reset' && (
            <div
              className="px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-3"
              style={{ backgroundColor: 'var(--mg-bg)', borderColor: 'var(--mg-border)' }}
            >
              <span className="text-xs" style={{ color: 'var(--mg-muted)' }}>
                New installation detected. Use the step-by-step Setup Guide to configure your admin account and libraries.
              </span>
              <button
                type="button"
                onClick={onOpenSetupGuide}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold text-white whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--mg-accent)' }}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Setup Guide</span>
              </button>
            </div>
          )}

          {mode !== 'reset' ? (
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-lg border"
              style={{ backgroundColor: 'var(--mg-bg)', borderColor: 'var(--mg-border)' }}
            >
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setInfoMessage('');
                }}
                className="flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-colors"
                style={{
                  backgroundColor: mode === 'login' ? 'var(--mg-accent)' : 'transparent',
                  color: mode === 'login' ? '#ffffff' : 'var(--mg-muted)',
                }}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setInfoMessage('');
                  setNeeds2fa(false);
                }}
                className="flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-colors"
                style={{
                  backgroundColor: mode === 'register' ? 'var(--mg-accent)' : 'transparent',
                  color: mode === 'register' ? '#ffffff' : 'var(--mg-muted)',
                }}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Create Account</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setResetStep('request');
                setError('');
                setInfoMessage('');
              }}
              className="self-start inline-flex items-center gap-1.5 text-xs font-medium hover:underline"
              style={{ color: 'var(--mg-accent)' }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Sign In</span>
            </button>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-400">
              {error}
            </div>
          )}

          {infoMessage && (
            <div className="px-3.5 py-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-400">
              {infoMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            <label className="flex flex-col gap-1 text-xs font-medium">
              <span>{mode === 'reset' ? 'Username or Email' : 'Username'}</span>
              <input
                type="text"
                required
                minLength={mode === 'register' ? 3 : 1}
                maxLength={64}
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={mode === 'reset' ? 'admin or username' : 'e.g. alex_media'}
                className="px-3 py-2 rounded-lg border text-sm outline-none"
                style={{
                  backgroundColor: 'var(--mg-bg)',
                  borderColor: 'var(--mg-border)',
                  color: 'var(--mg-text)',
                }}
              />
            </label>

            {mode === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs font-medium">
                  <span>Display Name (optional)</span>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex"
                    className="px-3 py-2 rounded-lg border text-sm outline-none"
                    style={{
                      backgroundColor: 'var(--mg-bg)',
                      borderColor: 'var(--mg-border)',
                      color: 'var(--mg-text)',
                    }}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium">
                  <span>Email (optional)</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="alex@example.com"
                    className="px-3 py-2 rounded-lg border text-sm outline-none"
                    style={{
                      backgroundColor: 'var(--mg-bg)',
                      borderColor: 'var(--mg-border)',
                      color: 'var(--mg-text)',
                    }}
                  />
                </label>
              </div>
            )}

            {mode === 'reset' && resetStep === 'confirm' && (
              <label className="flex flex-col gap-1 text-xs font-medium">
                <span>Recovery Code (from email or server log / RECOVERY_CODE.txt)</span>
                <input
                  type="text"
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                  placeholder="A1B2-C3D4"
                  className="px-3 py-2 rounded-lg border text-sm font-mono uppercase outline-none"
                  style={{
                    backgroundColor: 'var(--mg-bg)',
                    borderColor: 'var(--mg-border)',
                    color: 'var(--mg-text)',
                  }}
                />
              </label>
            )}

            {(mode !== 'reset' || resetStep === 'confirm') && (
              <label className="flex flex-col gap-1 text-xs font-medium">
                <div className="flex items-center justify-between gap-2">
                  <span>
                    {mode === 'reset'
                      ? 'New Password (min 8 chars)'
                      : `Password${mode === 'register' ? ' (min 8 chars)' : ''}`}
                  </span>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setResetStep('request');
                        setError('');
                        setInfoMessage('');
                        setPassword('');
                        setPassword2('');
                      }}
                      className="text-[11px] font-medium hover:underline"
                      style={{ color: 'var(--mg-accent)' }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'login' ? 1 : 8}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 pr-10 rounded-lg border text-sm outline-none"
                    style={{
                      backgroundColor: 'var(--mg-bg)',
                      borderColor: 'var(--mg-border)',
                      color: 'var(--mg-text)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-70 hover:opacity-100"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
            )}

            {(mode === 'register' || (mode === 'reset' && resetStep === 'confirm')) && (
              <label className="flex flex-col gap-1 text-xs font-medium">
                <span>{mode === 'reset' ? 'Confirm New Password' : 'Confirm Password'}</span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password2}
                  onChange={(e) => setPassword2(e.target.value)}
                  placeholder="••••••••"
                  className="px-3 py-2 rounded-lg border text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--mg-bg)',
                    borderColor: 'var(--mg-border)',
                    color: 'var(--mg-text)',
                  }}
                />
              </label>
            )}

            {mode === 'reset' && resetStep === 'confirm' && (
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--mg-muted)' }}>
                <input
                  type="checkbox"
                  checked={resetClear2fa}
                  onChange={(e) => setResetClear2fa(e.target.checked)}
                  className="accent-[var(--mg-accent)]"
                />
                <span>Also disable 2FA on this account</span>
              </label>
            )}

            {mode === 'login' && (
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--mg-muted)' }}>
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="accent-[var(--mg-accent)]"
                />
                <span>Keep me signed in on this device (30 days)</span>
              </label>
            )}

            {mode === 'login' && needs2fa && (
              <label className="flex flex-col gap-1 text-xs font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--mg-accent)' }} />
                  <span>2FA Verification Code</span>
                </span>
                <input
                  type="text"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="6-digit authenticator code"
                  className="px-3 py-2 rounded-lg border text-sm font-mono text-center outline-none"
                  style={{
                    backgroundColor: 'var(--mg-bg)',
                    borderColor: 'var(--mg-border)',
                    color: 'var(--mg-text)',
                  }}
                />
              </label>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white transition-opacity disabled:opacity-50"
              style={{ backgroundColor: 'var(--mg-accent)' }}
            >
              {mode === 'login' ? (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>{busy ? 'Signing in...' : 'Sign In'}</span>
                </>
              ) : mode === 'reset' ? (
                <>
                  <KeyRound className="w-4 h-4" />
                  <span>
                    {busy
                      ? 'Processing...'
                      : resetStep === 'request'
                      ? 'Send / Generate Recovery Code'
                      : 'Reset Password'}
                  </span>
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>
                    {busy
                      ? 'Creating account...'
                      : !hasAdmin
                      ? 'Create Administrator Account'
                      : 'Create User Account'}
                  </span>
                </>
              )}
            </button>

            {mode === 'reset' && (
              <div
                className="p-3 rounded-lg border text-[11px] flex flex-col gap-1"
                style={{ backgroundColor: 'var(--mg-bg)', borderColor: 'var(--mg-border)', color: 'var(--mg-muted)' }}
              >
                <div className="font-semibold" style={{ color: 'var(--mg-text)' }}>
                  SSH Recovery Option (Headless Server)
                </div>
                <div>
                  If you don&apos;t have SMTP configured, read the code from server logs or run over SSH:
                </div>
                <code className="font-mono text-[10px] break-all" style={{ color: 'var(--mg-accent)' }}>
                  mediagrabber --reset-password {username.trim() || '<username>'}
                </code>
                {recoveryHintPath && (
                  <code className="font-mono text-[10px] break-all opacity-80">
                    Code file: {recoveryHintPath}
                  </code>
                )}
                {resetStep === 'request' && (
                  <button
                    type="button"
                    onClick={() => setResetStep('confirm')}
                    className="self-start mt-1 text-[11px] font-medium hover:underline"
                    style={{ color: 'var(--mg-accent)' }}
                  >
                    Already have a recovery code? Enter it
                  </button>
                )}
              </div>
            )}
          </form>
        </div>
      </main>
    </div>
  );
};
