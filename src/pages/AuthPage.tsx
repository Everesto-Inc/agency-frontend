import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Ban } from 'lucide-react';
import { ApiError, messageOf } from '@/api/errors';
import { tokens } from '@/api/tokens';
import { useAuth } from '@/auth/AuthContext';
import { Brand } from '@/components/Layout';
import { Alert, Button, Input } from '@/components/ui';

const ASSISTANTS = [
  { name: 'EV Helper', line: 'Range, charging and real cost of an electric car — for your country.', color: 'bg-label-green' },
  { name: 'Product Finder', line: 'Finds shops, checks prices, ranks the best offer.', color: 'bg-label-yellow' },
  { name: 'Finance Analyst', line: 'A small team of analysts looks at a stock for you.', color: 'bg-label-purple' },
];

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { login, register } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // deactivated: told by the sign-in itself, or the session was ended by an admin while open
  const [disabled, setDisabled] = useState(() => tokens.endReason() === 'disabled');
  const isLogin = mode === 'login';
  const code = error instanceof ApiError ? error.code : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDisabled(false);
    try {
      await (isLogin ? login(email, password) : register(email, password));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_DISABLED') setDisabled(true);
      else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-surface text-ink">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Brand />
      </header>

      <main className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-12 pt-6 sm:px-6 md:grid-cols-[1.1fr_1fr] md:pt-16">
        <section>
          <h1 className="font-serif text-4xl leading-[1.1] tracking-tight sm:text-[56px]">
            Ask once.<br />The right assistant answers.
          </h1>
          <p className="mt-5 max-w-lg text-lg text-muted">
            One question box, several specialist AI assistants behind it. Every answer shows what it cost.
          </p>
          <ul className="mt-10 hidden max-w-lg divide-y divide-line border-y border-line sm:block" aria-label="Assistants">
            {ASSISTANTS.map(a => (
              <li key={a.name} className="flex gap-3 py-3.5">
                <span className={`mt-2 size-2 shrink-0 rounded-full ${a.color}`} aria-hidden />
                <span>
                  <span className="block font-medium">{a.name}</span>
                  <span className="block text-sm text-muted">{a.line}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card mx-auto w-full max-w-md p-6 shadow-[var(--shadow-lift)] sm:p-8">
          {/* two tabs, the current one highlighted: always clear which form this is */}
          <nav className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-black/5 p-1 dark:bg-white/5" aria-label="Sign in or create an account">
            {([['/login', 'Sign in', isLogin], ['/register', 'Create account', !isLogin]] as const).map(([to, label, on]) => (
              <Link key={to} to={to} aria-current={on ? 'page' : undefined}
                className={on
                  ? 'rounded-lg bg-panel py-2 text-center text-sm font-semibold text-ink shadow-[var(--shadow-card)]'
                  : 'rounded-lg py-2 text-center text-sm font-medium text-muted hover:text-ink'}>
                {label}
              </Link>
            ))}
          </nav>
          <h2 className="font-serif text-[28px]">{isLogin ? 'Welcome back' : 'Create your account'}</h2>
          <p className="mt-1 text-sm text-muted">
            {isLogin ? 'Sign in to continue.' : 'An admin activates new accounts before the first question.'}
          </p>
          {disabled && (
            <div role="alert" className="mt-5 flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-100">
              <Ban className="mt-0.5 size-5 shrink-0" aria-hidden />
              <div>
                <p className="font-semibold">An admin has deactivated this account</p>
                <p className="mt-0.5 opacity-90">You can't sign in with it for now. If you think this is a mistake, contact the admin who invited you.</p>
              </div>
            </div>
          )}
          <form onSubmit={submit} className="mt-6 space-y-4">
            <Input label="Email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
            <Input
              label="Password" type="password" required minLength={isLogin ? undefined : 10}
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              hint={isLogin ? undefined : 'At least 10 characters.'}
              value={password} onChange={e => setPassword(e.target.value)}
            />
            {error != null && (
              <Alert>
                {code === 'CONFLICT' && !isLogin ? (
                  <>This email already has an account. <Link to="/login" className="underline">Sign in instead</Link>.</>
                ) : code === 'UNAUTHORIZED' && isLogin ? (
                  <>Wrong email or password. New here? <Link to="/register" className="underline">Create an account</Link> first.</>
                ) : messageOf(error)}
              </Alert>
            )}
            <Button type="submit" busy={busy} className="w-full">{isLogin ? 'Sign in' : 'Create account'}</Button>
          </form>
          <p className="mt-6 text-center text-sm text-muted">
            {isLogin ? 'New here? ' : 'Already have an account? '}
            <Link to={isLogin ? '/register' : '/login'} className="font-medium text-brand hover:underline">
              {isLogin ? 'Create an account' : 'Sign in'}
            </Link>
          </p>
        </section>
      </main>
    </div>
  );
}
