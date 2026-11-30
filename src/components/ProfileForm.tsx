import clsx from 'clsx';
import { Check, ChevronDown } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { countries, latestBirthDate, OCCUPATIONS, REFERRALS, USE_CASES, type Draft, type Errors, type Referral } from '@/lib/profile';

/** The "who you are" fields — sign-up step 2, first completion for older accounts, Account → Profile.
 *  Controlled: the parent owns the draft, validation and submit; this only draws and reports changes. */
export function ProfileForm({ draft, onChange, errors, optionalOpen = false }: {
  draft: Draft; onChange: (d: Draft) => void; errors: Errors; optionalOpen?: boolean;
}) {
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => onChange({ ...draft, [k]: v });
  const [more, setMore] = useState(optionalOpen);
  const list = useMemo(() => countries(), []);
  const student = draft.occupation === 'student';

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="First name" autoComplete="given-name" value={draft.first_name} error={errors.first_name}
          onChange={v => set('first_name', v)} maxLength={60} autoFocus />
        <TextField label="Last name" autoComplete="family-name" value={draft.last_name} error={errors.last_name}
          onChange={v => set('last_name', v)} maxLength={60} />
      </div>

      <TextField label="Date of birth" type="date" autoComplete="bday" value={draft.date_of_birth} error={errors.date_of_birth}
        onChange={v => set('date_of_birth', v)} max={latestBirthDate()} min="1900-01-01"
        hint="You need to be at least 16. Never shown to anyone, never sent to an AI." />

      <fieldset>
        <legend className="text-sm font-medium text-ink">What do you do?</legend>
        <div role="radiogroup" aria-invalid={!!errors.occupation} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {OCCUPATIONS.map(o => {
            const on = draft.occupation === o.value;
            return (
              <button key={o.value} type="button" role="radio" aria-checked={on} title={o.hint}
                onClick={() => set('occupation', o.value)}
                className={clsx('flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition',
                  on ? 'border-brand bg-brand-soft font-semibold text-ink ring-2 ring-brand/15' : 'border-line bg-panel text-ink/85 hover:border-ink/25')}>
                {o.label}
                {on && <Check className="size-4 shrink-0 text-brand" aria-hidden />}
              </button>
            );
          })}
        </div>
        <FieldMessage error={errors.occupation} />
        {draft.occupation === 'other' && (
          <div className="mt-3">
            <TextField label="Your occupation" value={draft.occupation_other} error={errors.occupation_other}
              onChange={v => set('occupation_other', v)} maxLength={80} placeholder="e.g. Pilot, Architect, Farmer" autoFocus />
          </div>
        )}
      </fieldset>

      <div className="rounded-xl border border-line">
        <button type="button" onClick={() => setMore(m => !m)} aria-expanded={more}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-ink">
          <span>A bit more about you <span className="font-normal text-muted">— optional</span></span>
          <ChevronDown className={clsx('size-4 text-muted transition', more && 'rotate-180')} aria-hidden />
        </button>
        {more && (
          <div className="space-y-4 border-t border-line px-4 pb-4 pt-4">
            <TextField label={student ? 'School or university' : 'Company or organisation'} autoComplete="organization"
              value={draft.organization} error={errors.organization} onChange={v => set('organization', v)} maxLength={120} />
            <SelectField label="Country" value={draft.country} onChange={v => set('country', v)} autoComplete="country">
              <option value="">Prefer not to say</option>
              {list.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
            </SelectField>
            <fieldset>
              <legend className="text-sm font-medium text-ink">What would you like help with?</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {USE_CASES.map(u => {
                  const on = draft.use_cases.includes(u.value);
                  return (
                    <button key={u.value} type="button" role="checkbox" aria-checked={on}
                      onClick={() => set('use_cases', on ? draft.use_cases.filter(x => x !== u.value) : [...draft.use_cases, u.value])}
                      className={clsx('inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition',
                        on ? 'border-brand bg-brand-soft font-medium text-ink' : 'border-line bg-panel text-ink/80 hover:border-ink/25')}>
                      {on && <Check className="size-3.5" aria-hidden />}{u.label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <SelectField label="How did you hear about us?" value={draft.referral} onChange={v => set('referral', v as Referral | '')}>
              <option value="">Prefer not to say</option>
              {REFERRALS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
            </SelectField>
          </div>
        )}
      </div>
    </div>
  );
}

export function FieldMessage({ error, id }: { error?: string; id?: string }) {
  return error ? <p id={id} role="alert" className="mt-1.5 text-xs font-medium text-danger">{error}</p> : null;
}

const fieldClass = (error?: string) => clsx(
  'block min-h-11 w-full rounded-xl border bg-panel px-3 text-base text-ink placeholder:text-muted focus:outline-none focus:ring-2 sm:text-sm',
  error ? 'border-danger focus:ring-danger/20' : 'border-line focus:border-brand focus:ring-brand/20',
);

export function TextField({ label, value, onChange, error, hint, ...rest }: {
  label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">{label}</label>
      <input id={id} value={value} onChange={e => onChange(e.target.value)} aria-invalid={!!error}
        aria-describedby={error ? `${id}-e` : hint ? `${id}-h` : undefined} className={fieldClass(error)} {...rest} />
      {error ? <FieldMessage error={error} id={`${id}-e`} /> : hint && <p id={`${id}-h`} className="mt-1.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

function SelectField({ label, value, onChange, children, autoComplete }: {
  label: string; value: string; onChange: (v: string) => void; children: ReactNode; autoComplete?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">{label}</label>
      <select id={id} value={value} onChange={e => onChange(e.target.value)} autoComplete={autoComplete} className={fieldClass()}>
        {children}
      </select>
    </div>
  );
}
