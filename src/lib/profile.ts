/**
 * Sign-up profile: options, the validation rules (a MIRROR of agency_platform.auth.profiles — the server is the
 * authority, this is only for instant feedback), and mapping server errors back onto form fields.
 * Pure: no React, unit-tested.
 */
import type { Schemas } from '@/api/client';
import { ApiError } from '@/api/errors';

export type Occupation = Schemas['ProfileIn']['occupation'];
export type UseCase = NonNullable<Schemas['ProfileIn']['use_cases']>[number];
export type Referral = NonNullable<Schemas['ProfileIn']['referral']>;

export const MIN_AGE = 16;
export const MAX_AGE = 120;

export const OCCUPATIONS: { value: Occupation; label: string; hint: string }[] = [
  { value: 'student', label: 'Student', hint: 'school, university, apprenticeship' },
  { value: 'software_it', label: 'Software & IT', hint: 'developer, data, ops, product' },
  { value: 'engineering', label: 'Engineering', hint: 'mechanical, electrical, civil…' },
  { value: 'business_finance', label: 'Business & finance', hint: 'sales, marketing, management' },
  { value: 'healthcare', label: 'Healthcare', hint: 'medical, care, pharma' },
  { value: 'education', label: 'Education', hint: 'teacher, trainer, research' },
  { value: 'other', label: 'Other', hint: 'tell us in a few words' },
];

export const USE_CASES: { value: UseCase; label: string }[] = [
  { value: 'ev', label: 'Switching to an electric car' },
  { value: 'shopping', label: 'Finding the best price' },
  { value: 'finance', label: 'Understanding stocks' },
  { value: 'other', label: 'Something else' },
];

export const REFERRALS: { value: Referral; label: string }[] = [
  { value: 'friend', label: 'A friend or colleague' },
  { value: 'search', label: 'A search engine' },
  { value: 'social', label: 'Social media' },
  { value: 'work_school', label: 'Work or school' },
  { value: 'event', label: 'An event or talk' },
  { value: 'other', label: 'Somewhere else' },
];

/** ISO 3166-1 alpha-2; names come from the browser (Intl.DisplayNames) in the user's language. */
const COUNTRY_CODES = ('AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH '
  + 'CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN '
  + 'HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG '
  + 'MH MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA '
  + 'SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU '
  + 'WS XK YE ZA ZM ZW').split(' ');

export function countries(locale?: string): { code: string; name: string }[] {
  let names: Intl.DisplayNames | null = null;
  try { names = new Intl.DisplayNames(locale ? [locale] : undefined, { type: 'region' }); } catch { /* very old browser */ }
  return COUNTRY_CODES
    .map(code => ({ code, name: names?.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}

/** The browser's own region, e.g. "fr-FR" → "FR" (pre-selects the country; the user can change it). */
export function guessCountry(languages: readonly string[] = typeof navigator !== 'undefined' ? navigator.languages : []): string {
  for (const l of languages) {
    const region = l.split('-')[1]?.toUpperCase();
    if (region && COUNTRY_CODES.includes(region)) return region;
  }
  return '';
}

export type Draft = {
  first_name: string; last_name: string; date_of_birth: string; occupation: Occupation | '';
  occupation_other: string; organization: string; country: string; use_cases: UseCase[]; referral: Referral | '';
};
export type Field = keyof Draft | 'accept_terms' | 'email' | 'password';
export type Errors = Partial<Record<Field, string>>;

export const emptyDraft = (country = ''): Draft => ({
  first_name: '', last_name: '', date_of_birth: '', occupation: '', occupation_other: '', organization: '',
  country, use_cases: [], referral: '',
});

export function draftOf(p: Schemas['ProfileOut']): Draft {
  return {
    first_name: p.first_name, last_name: p.last_name, date_of_birth: p.date_of_birth, occupation: p.occupation,
    occupation_other: p.occupation_other ?? '', organization: p.organization ?? '', country: p.country ?? '',
    use_cases: (p.use_cases ?? []) as UseCase[], referral: (p.referral ?? '') as Referral | '',
  };
}

// same rule as the server: letters of any script, joined by single spaces / hyphens / apostrophes / dots
const NAME = /^\p{L}+(?:[ '’.-]\p{L}+)*\.?$/u;
const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');

export function nameError(raw: string): string | undefined {
  const v = tidy(raw);
  if (!v) return 'Required';
  if (v.length > 60) return 'At most 60 characters';
  if (!NAME.test(v)) return 'Letters only — spaces, hyphens and apostrophes are fine';
  return undefined;
}

/** Whole years; a 29 February birthday counts from 1 March in other years (same as the server). */
export function ageOn(born: Date, today: Date): number {
  const [by, bm, bd] = [born.getUTCFullYear(), born.getUTCMonth(), born.getUTCDate()];
  const [ty, tm, td] = [today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()];
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

export function birthError(iso: string, today = new Date()): string | undefined {
  if (!iso) return 'Required';
  const born = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(born.getTime())) return 'Use a valid date';
  if (born.getTime() > today.getTime()) return "Can't be in the future";
  const age = ageOn(born, today);
  if (age < MIN_AGE) return `You must be at least ${MIN_AGE} to create an account`;
  if (age > MAX_AGE) return 'Please check the year';
  return undefined;
}

/** Latest allowed date of birth (for the date picker's max), YYYY-MM-DD. */
export function latestBirthDate(today = new Date()): string {
  const d = new Date(Date.UTC(today.getUTCFullYear() - MIN_AGE, today.getUTCMonth(), today.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

export function validateProfile(d: Draft, today = new Date()): Errors {
  const e: Errors = {};
  const set = (k: Field, m?: string) => { if (m) e[k] = m; };
  set('first_name', nameError(d.first_name));
  set('last_name', nameError(d.last_name));
  set('date_of_birth', birthError(d.date_of_birth, today));
  if (!d.occupation) e.occupation = 'Pick the closest one';
  if (d.occupation === 'other' && !tidy(d.occupation_other)) e.occupation_other = 'Tell us your occupation';
  if (tidy(d.occupation_other).length > 80) e.occupation_other = 'At most 80 characters';
  if (tidy(d.organization).length > 120) e.organization = 'At most 120 characters';
  return e;
}

/** What the API receives: trimmed, empty optional fields left out, 'other' text only with occupation 'other'. */
export function toProfileFields(d: Draft): Schemas['ProfileFields'] {
  const opt = (s: string) => (tidy(s) ? tidy(s) : null);
  return {
    first_name: tidy(d.first_name), last_name: tidy(d.last_name), date_of_birth: d.date_of_birth,
    occupation: d.occupation as Occupation,
    occupation_other: d.occupation === 'other' ? opt(d.occupation_other) : null,
    organization: opt(d.organization), country: d.country || null,
    use_cases: [...new Set(d.use_cases)], referral: d.referral || null,
  };
}

export const toProfileIn = (d: Draft): Schemas['ProfileIn'] => ({ ...toProfileFields(d), accept_terms: true });

/** Server validation errors → the form field they belong to (loc ["body","profile","first_name"] → first_name). */
export function fieldErrors(err: unknown): Errors {
  if (!(err instanceof ApiError) || !Array.isArray(err.details?.errors)) return {};
  const out: Errors = {};
  for (const x of err.details.errors as { loc?: (string | number)[]; msg?: string }[]) {
    const msg = (x.msg ?? '').replace(/^Value error, /, '').replace(/^value is not a valid email address: /, '');
    const last = String(x.loc?.[x.loc.length - 1] ?? '');
    // model-level checks say which field in the message ("occupation_other: tell us your occupation")
    const [named, rest] = msg.includes(': ') ? msg.split(/: (.*)/s) : [null, msg];
    const field = (named && /^[a-z_]+$/.test(named) ? named : last) as Field;
    out[field] ??= cap(named && /^[a-z_]+$/.test(named) ? rest : msg);
  }
  return out;
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Password strength 0–4 (length + variety), for the meter under the field. Not a rule: the server only needs ≥ 10. */
export function passwordStrength(pw: string): 0 | 1 | 2 | 3 | 4 {
  if (pw.length < 10) return pw ? 1 : 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(r => r.test(pw)).length;
  const score = (pw.length >= 14 ? 1 : 0) + (pw.length >= 20 ? 1 : 0) + (kinds >= 3 ? 1 : 0) + 1;
  return Math.min(4, score) as 1 | 2 | 3 | 4;
}

/** "Good evening, Jacer" — the first name when we know it. */
export function greetingFor(firstName: string | null | undefined, now = new Date()): string {
  const h = now.getHours();
  const part = h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return firstName ? `${part}, ${firstName}` : part === 'Up late' ? 'Up late?' : part;
}
