import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { api, unwrap } from '@/api/client';
import { messageOf } from '@/api/errors';
import { isAdmin, useAuth, useMe } from '@/auth/AuthContext';
import { Alert, Board, BoardHeader, Button, Card, Input, Label, List } from '@/components/ui';
import { preferenceLabel, preferenceText } from '@/lib/advisor';
import { ProfileForm } from '@/components/ProfileForm';
import {
  countries, draftOf, fieldErrors, toProfileFields, USE_CASES, validateProfile, type Draft, type Errors,
} from '@/lib/profile';

export default function AccountPage() {
  const me = useMe();
  return (
    <>
      <BoardHeader title="Account" sub={me.profile ? `${me.profile.first_name} ${me.profile.last_name} · ${me.email}` : me.email} />
      <Board>
        {me.profile && <List title="You"><ProfileCard /></List>}
        <List title="Account">
          <Card labels={['blue']}>
            <dl className="space-y-2 text-sm">
              <Row k="Email"><span className="break-all">{me.email}</span></Row>
              <Row k="Plan"><Label color={me.plan === 'none' ? 'yellow' : 'green'}>{me.plan_display_name}</Label></Row>
              <Row k="Role">{isAdmin(me) ? <Label color="purple">admin</Label> : me.role}</Row>
              <Row k="Assistants">{me.entitled_topics.length ? me.entitled_topics.join(', ') : 'none yet'}</Row>
            </dl>
          </Card>
        </List>
        <List title="Password"><PasswordCard /></List>
        <List title="About you"><AboutYouCard /></List>
        <List title="Your data"><ExportCard /></List>
      </Board>
    </>
  );
}

/** Who you are (sign-up form): read, then Edit → the same form as at sign-up → PUT /auth/me/profile. */
function ProfileCard() {
  const me = useMe();
  const { reloadMe } = useAuth();
  const p = me.profile!;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => draftOf(p));
  const [errors, setErrors] = useState<Errors>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const country = useMemo(() => countries().find(c => c.code === p.country)?.name, [p.country]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const err = validateProfile(draft);
    setErrors(err); setGeneral(null);
    if (Object.keys(err).length) return;
    setBusy(true);
    try {
      await unwrap(api.PUT('/api/v1/auth/me/profile', { body: toProfileFields(draft) }));
      await reloadMe();
      setEditing(false);
    } catch (ex) {
      const f = fieldErrors(ex);
      if (Object.keys(f).length) setErrors(f); else setGeneral(messageOf(ex));
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <Card labels={['green']}>
        <form onSubmit={save} className="space-y-4" noValidate>
          <ProfileForm draft={draft} onChange={setDraft} errors={errors} optionalOpen />
          {general && <Alert>{general}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" busy={busy} className="flex-1">Save</Button>
            <button type="button" onClick={() => { setEditing(false); setDraft(draftOf(p)); setErrors({}); }}
              className="rounded-lg px-4 text-sm font-semibold hover:bg-black/5 dark:hover:bg-white/10">Cancel</button>
          </div>
        </form>
      </Card>
    );
  }
  return (
    <Card labels={['green']}>
      <dl className="space-y-2 text-sm">
        <Row k="Name">{p.first_name} {p.last_name}</Row>
        <Row k="Born">{new Date(`${p.date_of_birth}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })}</Row>
        <Row k="Occupation">{p.occupation === 'other' ? p.occupation_other : p.occupation_label}</Row>
        {p.organization && <Row k={p.occupation === 'student' ? 'School' : 'Organisation'}>{p.organization}</Row>}
        {country && <Row k="Country">{country}</Row>}
        {(p.use_cases?.length ?? 0) > 0 && (
          <Row k="Interested in">{p.use_cases!.map(u => USE_CASES.find(x => x.value === u)?.label ?? u).join(', ')}</Row>
        )}
      </dl>
      <button type="button" onClick={() => setEditing(true)}
        className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline">
        <Pencil className="size-3.5" aria-hidden /> Edit
      </button>
    </Card>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="flex justify-between gap-3"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{children}</dd></div>;
}

function PasswordCard() {
  const { logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await unwrap(api.PUT('/api/v1/auth/me/password', { body: { current_password: current, new_password: next } }));
      setDone(true);
      setTimeout(logout, 2500); // every session was revoked — sign in again with the new password
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card labels={['orange']}>
      {done ? <Alert tone="ok">Password changed. Signing you out — sign in with the new one.</Alert> : (
        <form onSubmit={submit} className="space-y-3">
          <Input label="Current password" type="password" autoComplete="current-password" required value={current} onChange={e => setCurrent(e.target.value)} />
          <Input label="New password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters. You'll be signed out everywhere." value={next} onChange={e => setNext(e.target.value)} />
          {error && <Alert>{error}</Alert>}
          <Button type="submit" busy={busy} className="w-full">Change password</Button>
        </form>
      )}
    </Card>
  );
}

function ExportCard() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    setBusy(true); setError(null);
    try {
      const data = await unwrap(api.GET('/api/v1/auth/me/export'));
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: 'agency-my-data.json' });
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card labels={['green']}>
      <p className="text-sm text-muted">Everything the agency stores about you — account, questions, usage — as one JSON file.</p>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      <Button variant="subtle" onClick={download} busy={busy} className="mt-3 w-full bg-black/5 dark:bg-white/10"><Download className="size-4" /> Download my data</Button>
    </Card>
  );
}

/** "About you": the answers the advisor saved — so nobody is asked twice. See them, forget one or all. */
function AboutYouCard() {
  const qc = useQueryClient();
  const prefs = useQuery({ queryKey: ['profile'], queryFn: () => unwrap(api.GET('/api/v1/profile')) });
  const forget = useMutation({
    mutationFn: (q: { domain?: string; key?: string }) => unwrap(api.DELETE('/api/v1/profile', { params: { query: q } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });
  const rows = prefs.data ?? [];
  return (
    <Card labels={['purple']}>
      <p className="text-sm text-muted">Answers you gave the advisor, used so you're never asked twice. Forget any of them anytime.</p>
      {prefs.error && <div className="mt-3"><Alert>{messageOf(prefs.error)}</Alert></div>}
      {forget.error && <div className="mt-3"><Alert>{messageOf(forget.error)}</Alert></div>}
      {rows.length === 0 && !prefs.isPending && <p className="mt-3 text-sm">Nothing saved yet.</p>}
      {rows.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-sm">
          {rows.map(p => (
            <li key={`${p.domain}.${p.key}`} className="flex items-center justify-between gap-2">
              <span className="text-muted">{preferenceLabel(p.key)}</span>
              <span className="flex items-center gap-1 text-right font-medium">
                {preferenceText(p)}
                <button className="rounded p-1 text-muted hover:bg-black/5 hover:text-ink dark:hover:bg-white/10"
                  aria-label={`Forget ${preferenceLabel(p.key)}`} onClick={() => forget.mutate({ domain: p.domain, key: p.key })}>
                  <Trash2 className="size-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <Button variant="subtle" className="mt-3 w-full bg-black/5 dark:bg-white/10" busy={forget.isPending}
          onClick={() => { if (window.confirm('Forget every saved answer? The advisor will ask again next time.')) forget.mutate({}); }}>Forget everything</Button>
      )}
    </Card>
  );
}
