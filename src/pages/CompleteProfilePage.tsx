import { LogOut } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, unwrap } from '@/api/client';
import { messageOf } from '@/api/errors';
import { useAuth, useMe } from '@/auth/AuthContext';
import { Brand } from '@/components/Layout';
import { ProfileForm } from '@/components/ProfileForm';
import { Alert, Button } from '@/components/ui';
import { emptyDraft, fieldErrors, guessCountry, toProfileIn, validateProfile, type Draft, type Errors } from '@/lib/profile';
import { Terms } from './AuthPage';

/** Accounts created before the sign-up form asked "who are you": filled in once, then the app opens as usual. */
export default function CompleteProfilePage() {
  const me = useMe();
  const { reloadMe, logout } = useAuth();
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(guessCountry()));
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const err = validateProfile(draft);
    if (!terms) err.accept_terms = 'Please accept to continue';
    setErrors(err); setGeneral(null);
    if (Object.keys(err).length) return;
    setBusy(true);
    try {
      await unwrap(api.POST('/api/v1/auth/me/profile', { body: toProfileIn(draft) }));
      await reloadMe();                                   // me.profile is set → the app opens
    } catch (ex) {
      const fields = fieldErrors(ex);
      if (Object.keys(fields).length) setErrors(fields); else setGeneral(messageOf(ex));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-surface text-ink">
      <header className="mx-auto flex h-16 max-w-2xl items-center justify-between px-4 sm:px-6">
        <Brand />
        <button type="button" onClick={logout} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-muted hover:text-ink">
          <LogOut className="size-4" aria-hidden /> Sign out
        </button>
      </header>
      <main className="mx-auto max-w-2xl px-4 pb-12 pt-4 sm:px-6">
        <section className="card p-6 shadow-[var(--shadow-lift)] sm:p-8">
          <p className="text-sm text-muted">Signed in as <strong className="text-ink">{me.email}</strong></p>
          <h1 className="mt-1 font-serif text-[32px] leading-tight">One more thing — who are you?</h1>
          <p className="mt-1 text-sm text-muted">We now ask everyone for a few details. It takes 30 seconds, and you only do it once.</p>
          <form onSubmit={submit} className="mt-6 space-y-5" noValidate>
            <ProfileForm draft={draft} onChange={setDraft} errors={errors} />
            <Terms checked={terms} onChange={setTerms} error={errors.accept_terms} />
            {general && <Alert>{general}</Alert>}
            <Button type="submit" busy={busy} className="w-full">Save and continue</Button>
          </form>
        </section>
      </main>
    </div>
  );
}
