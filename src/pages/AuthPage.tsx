import clsx from 'clsx';
import { ArrowLeft, Ban, Eye, EyeOff } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ApiError, messageOf } from '@/api/errors';
import { tokens } from '@/api/tokens';
import { useAuth } from '@/auth/AuthContext';
import { Brand } from '@/components/Layout';
import { FieldMessage, ProfileForm, TextField } from '@/components/ProfileForm';
import { Alert, Button } from '@/components/ui';
import {
  emptyDraft, fieldErrors, guessCountry, passwordStrength, toProfileIn, validateProfile, type Draft, type Errors,
} from '@/lib/profile';

const ASSISTANTS = [
  { name: 'EV Helper', line: 'Range, charging and real cost of an electric car — for your country.', color: 'bg-label-green' },
  { name: 'Product Finder', line: 'Finds shops, checks prices, ranks the best offer.', color: 'bg-label-yellow' },
  { name: 'Finance Analyst', line: 'A small team of analysts looks at a stock for you.', color: 'bg-label-purple' },
];

const DRAFT_KEY = 'agency.signup.draft';   // the half-filled form survives a reload (never the password)

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const isLogin = mode === 'login';
  return (
    <div className="min-h-dvh bg-surface text-ink">
      <header className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:px-6"><Brand /></header>
      <main className={clsx('mx-auto grid max-w-6xl items-start gap-12 px-4 pb-12 pt-6 sm:px-6 md:pt-12',
        isLogin ? 'md:grid-cols-[1.1fr_1fr] md:items-center' : 'md:grid-cols-[1fr_1.15fr]')}>
        <Hero />
        <section className="card mx-auto w-full max-w-lg p-6 shadow-[var(--shadow-lift)] sm:p-8">
          <Tabs isLogin={isLogin} />
          {isLogin ? <SignIn /> : <SignUp />}
        </section>
      </main>
    </div>
  );
}

function Hero() {
  return (
    <section className="md:sticky md:top-12">
      <h1 className="font-serif text-4xl leading-[1.1] tracking-tight sm:text-[56px]">Ask once.<br />The right assistant answers.</h1>
      <p className="mt-5 max-w-lg text-lg text-muted">One question box, several specialist AI assistants behind it. Every answer shows what it cost.</p>
      <ul className="mt-10 hidden max-w-lg divide-y divide-line border-y border-line sm:block" aria-label="Assistants">
        {ASSISTANTS.map(a => (
          <li key={a.name} className="flex gap-3 py-3.5">
            <span className={`mt-2 size-2 shrink-0 rounded-full ${a.color}`} aria-hidden />
            <span><span className="block font-medium">{a.name}</span><span className="block text-sm text-muted">{a.line}</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Two tabs, the current one highlighted: always clear which form this is. */
function Tabs({ isLogin }: { isLogin: boolean }) {
  return (
    <nav className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-black/5 p-1 dark:bg-white/5" aria-label="Sign in or create an account">
      {([['/login', 'Sign in', isLogin], ['/register', 'Create account', !isLogin]] as const).map(([to, label, on]) => (
        <Link key={to} to={to} aria-current={on ? 'page' : undefined}
          className={on ? 'rounded-lg bg-panel py-2 text-center text-sm font-semibold text-ink shadow-[var(--shadow-card)]'
            : 'rounded-lg py-2 text-center text-sm font-medium text-muted hover:text-ink'}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

// ------------------------------------------------------------------------------------------------ sign in
function SignIn() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // deactivated: told by the sign-in itself, or the session was ended by an admin while open
  const [disabled, setDisabled] = useState(() => tokens.endReason() === 'disabled');
  const code = error instanceof ApiError ? error.code : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null); setDisabled(false);
    try {
      await login(email, password);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_DISABLED') setDisabled(true);
      else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="font-serif text-[28px]">Welcome back</h2>
      <p className="mt-1 text-sm text-muted">Sign in to continue.</p>
      {disabled && <Deactivated />}
      <form onSubmit={submit} className="mt-6 space-y-4">
        <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={setEmail} />
        <PasswordField value={password} onChange={setPassword} autoComplete="current-password" />
        {error != null && (
          <Alert>
            {code === 'UNAUTHORIZED'
              ? <>Wrong email or password. New here? <Link to="/register" className="underline">Create an account</Link> first.</>
              : messageOf(error)}
          </Alert>
        )}
        <Button type="submit" busy={busy} className="w-full">Sign in</Button>
      </form>
    </>
  );
}

function Deactivated() {
  return (
    <div role="alert" className="mt-5 flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-100">
      <Ban className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div>
        <p className="font-semibold">An admin has deactivated this account</p>
        <p className="mt-0.5 opacity-90">You can't sign in with it for now. If you think this is a mistake, contact the admin who invited you.</p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ sign up
function loadDraft(): Draft {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (raw) return { ...emptyDraft(), ...JSON.parse(raw) };
  } catch { /* storage blocked */ }
  return emptyDraft(guessCountry());
}

/** Two steps: your account (email + password) → about you (profile + terms). ONE request at the end, so an
 *  account is never created half-filled; server errors go back to the field (and the step) they belong to. */
function SignUp() {
  const { register } = useAuth();
  const [step, setStep] = useState<1 | 2>(1);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [draft, setDraft] = useState<Draft>(loadDraft);
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [conflict, setConflict] = useState(false);
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft)); } catch { /* storage blocked */ }
  }, [draft]);

  const next = (e: FormEvent) => {
    e.preventDefault();
    const err: Errors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) err.email = 'Enter a valid email address';
    if (password.length < 10) err.password = 'At least 10 characters';
    setErrors(err); setConflict(false); setGeneral(null);
    if (Object.keys(err).length === 0) setStep(2);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const err = validateProfile(draft);
    if (!terms) err.accept_terms = 'Please accept to continue';
    setErrors(err); setGeneral(null);
    if (Object.keys(err).length) return;
    setBusy(true);
    try {
      await register(email.trim(), password, toProfileIn(draft));
      try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    } catch (ex) {
      const fields = fieldErrors(ex);
      if (ex instanceof ApiError && ex.code === 'CONFLICT') { setConflict(true); setStep(1); }
      else if (fields.email || fields.password) { setErrors(fields); setStep(1); }
      else if (Object.keys(fields).length) setErrors(fields);
      else setGeneral(messageOf(ex));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Steps step={step} />
      {step === 1 ? (
        <form onSubmit={next} className="mt-5 space-y-4" noValidate>
          <div>
            <h2 className="font-serif text-[28px]">Create your account</h2>
            <p className="mt-1 text-sm text-muted">An admin activates new accounts before the first question.</p>
          </div>
          <TextField label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={errors.email} autoFocus />
          {conflict && (
            <Alert>This email already has an account. <Link to="/login" className="underline">Sign in instead</Link>.</Alert>
          )}
          <PasswordField value={password} onChange={setPassword} autoComplete="new-password" error={errors.password} meter />
          <Button type="submit" className="w-full">Continue</Button>
        </form>
      ) : (
        <form onSubmit={submit} className="mt-5 space-y-5" noValidate>
          <div>
            <button type="button" onClick={() => setStep(1)} className="-ml-1 mb-2 inline-flex items-center gap-1 rounded-md px-1 text-sm text-muted hover:text-ink">
              <ArrowLeft className="size-4" aria-hidden /> {email}
            </button>
            <h2 className="font-serif text-[28px]">Tell us about you</h2>
            <p className="mt-1 text-sm text-muted">So the assistants know who they're talking to. Only you and the admins see it.</p>
          </div>
          <ProfileForm draft={draft} onChange={setDraft} errors={errors} />
          <Terms checked={terms} onChange={setTerms} error={errors.accept_terms} />
          {general && <Alert>{general}</Alert>}
          <Button type="submit" busy={busy} className="w-full">Create account</Button>
        </form>
      )}
    </>
  );
}

function Steps({ step }: { step: 1 | 2 }) {
  const items: [1 | 2, string][] = [[1, 'Your account'], [2, 'About you']];
  return (
    <ol className="flex items-center gap-2 text-xs font-medium" aria-label={`Step ${step} of 2`}>
      {items.map(([n, label], i) => (
        <li key={n} className="flex items-center gap-2" aria-current={n === step ? 'step' : undefined}>
          {i > 0 && <span className={clsx('h-px w-6', step >= n ? 'bg-brand' : 'bg-line')} aria-hidden />}
          <span className={clsx('inline-flex size-5 items-center justify-center rounded-full text-[11px]',
            step >= n ? 'bg-brand text-white' : 'bg-black/5 text-muted dark:bg-white/10')}>{n}</span>
          <span className={step === n ? 'text-ink' : 'text-muted'}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

export function Terms({ checked, onChange, error }: { checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  return (
    <div>
      <label className="flex items-start gap-3 text-sm text-ink/90">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} aria-invalid={!!error}
          className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]" />
        <span>
          I accept the terms of use and the privacy notice: my questions are answered by AI models, my question text
          is kept 30 days, and I can download or delete my data any time in Account.
        </span>
      </label>
      <FieldMessage error={error} />
    </div>
  );
}

function PasswordField({ value, onChange, autoComplete, error, meter }: {
  value: string; onChange: (v: string) => void; autoComplete: string; error?: string; meter?: boolean;
}) {
  const [show, setShow] = useState(false);
  const s = passwordStrength(value);
  const words = ['', 'Too short', 'Okay', 'Good', 'Strong'];
  return (
    <div>
      <div className="relative">
        <TextField label="Password" type={show ? 'text' : 'password'} autoComplete={autoComplete} value={value}
          onChange={onChange} error={error} className="pr-11" required
          hint={meter ? 'At least 10 characters — a short sentence works well.' : undefined} />
        <button type="button" onClick={() => setShow(v => !v)} aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-1.5 top-[30px] inline-flex size-9 items-center justify-center rounded-lg text-muted hover:text-ink">
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {meter && value && (
        <div className="mt-2 flex items-center gap-2" aria-live="polite">
          <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden>
            {[1, 2, 3, 4].map(i => (
              <span key={i} className={clsx('h-1 rounded-full', i <= s
                ? (s <= 1 ? 'bg-danger' : s === 2 ? 'bg-label-yellow' : 'bg-label-green') : 'bg-line')} />
            ))}
          </div>
          <span className="w-16 text-right text-xs text-muted">{words[s]}</span>
        </div>
      )}
    </div>
  );
}
