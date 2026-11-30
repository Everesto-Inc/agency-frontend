import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { messageOf } from '@/api/errors';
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
  const [error, setError] = useState<string | null>(null);
  const isLogin = mode === 'login';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await (isLogin ? login(email, password) : register(email, password));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-surface text-ink">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Brand />
        <Link to={isLogin ? '/register' : '/login'} className="rounded-lg px-3 py-2 text-sm font-medium text-ink/80 hover:bg-black/5 hover:text-ink dark:hover:bg-white/5">
          {isLogin ? 'Create account' : 'Sign in'}
        </Link>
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
          <h2 className="font-serif text-[28px]">{isLogin ? 'Welcome back' : 'Create your account'}</h2>
          <p className="mt-1 text-sm text-muted">
            {isLogin ? 'Sign in to continue.' : 'An admin activates new accounts before the first question.'}
          </p>
          <form onSubmit={submit} className="mt-6 space-y-4">
            <Input label="Email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
            <Input
              label="Password" type="password" required minLength={isLogin ? undefined : 10}
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              hint={isLogin ? undefined : 'At least 10 characters.'}
              value={password} onChange={e => setPassword(e.target.value)}
            />
            {error && <Alert>{error}</Alert>}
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
