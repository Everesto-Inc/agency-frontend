// Guided advisor — pure helpers for the pages (tested in advisor.test.ts).
import type { Schemas } from '@/api/client';

export type Step = Schemas['StepOut'];
export type Choice = Schemas['ChoiceOut'];
export type Preference = Schemas['PreferenceOut'];
export type Question = Schemas['QuestionOut'];
export type Switch = Schemas['SwitchOut'];

const BODY: Record<string, string> = { city: 'City car', family: 'Family / estate', suv: 'SUV', sporty: 'Sporty', van: 'Van / people carrier' };
const COUNTRY: Record<string, string> = {
  FR: 'France', DE: 'Germany', ES: 'Spain', IT: 'Italy', CZ: 'Czechia', SK: 'Slovakia', HU: 'Hungary', PL: 'Poland',
  PT: 'Portugal', RO: 'Romania', SI: 'Slovenia', BE: 'Belgium', NL: 'Netherlands', AT: 'Austria', SE: 'Sweden',
  GB: 'United Kingdom', TR: 'Türkiye', CN: 'China', KR: 'South Korea', JP: 'Japan', US: 'USA', MX: 'Mexico', IN: 'India', MA: 'Morocco',
};
const FIELD: Record<string, string> = {
  price_fr: 'price', body_type: 'body type', factory_country: 'where it is made', seats: 'seats', range_km: 'range', dc_kw: 'fast charging',
};
const eur = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
/** €1,234 (whole euros). */
export const euros = (n: number) => eur.format(n);
/** 3,573 kg → "3.6 t"; under a tonne stays in kg. */
export const co2Text = (kg: number) => (kg >= 1000 ? `${(kg / 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })} t` : `${Math.round(kg)} kg`);

export const fieldLabel = (f: string) => FIELD[f] ?? f.replace(/_/g, ' ');

/** A stored catalogue key as a name: 'kia|ev3' → 'Kia EV3', 'renault|5 e-tech' → 'Renault 5 E-Tech'. */
export const entityName = (e: string) => e.split('|').join(' ').split(' ')
  .map(w => (/\d/.test(w) ? w.toUpperCase() : w.replace(/(^|-)([a-z])/g, (_, d: string, c: string) => d + c.toUpperCase())))
  .join(' ');

/** A fact value in plain words (body types and country codes); anything else as is. */
export function valueLabel(field: string, value: unknown): string {
  if (field === 'body_type' && typeof value === 'string') return BODY[value] ?? value;
  if (field === 'factory_country' && typeof value === 'string') return COUNTRY[value] ?? value;
  if (field === 'price_fr' && typeof value === 'number') return eur.format(value);
  return String(value);
}

/** The facts of a car worth showing, as [label, text] — only known values, in a stable order. */
export function factRows(facts: Record<string, unknown>): [string, string][] {
  const rows: [string, string][] = [];
  const n = (k: string) => (typeof facts[k] === 'number' ? (facts[k] as number) : null);
  if (n('price_fr') != null) rows.push(['Price (FR)', `from ${eur.format(n('price_fr')!)}`]);
  if (n('range_km') != null) rows.push(['Range', `up to ${n('range_km')} km`]);
  if (n('dc_kw') != null) rows.push(['Fast charging', `up to ${Math.round(n('dc_kw')!)} kW`]);
  if (n('consumption_kwh_100km') != null) rows.push(['Consumption', `${n('consumption_kwh_100km')} kWh/100 km`]);
  if (typeof facts.body_type === 'string') rows.push(['Body', BODY[facts.body_type] ?? facts.body_type]);
  if (typeof facts.factory_country === 'string') rows.push(['Made in', COUNTRY[facts.factory_country] ?? facts.factory_country]);
  if (n('seats') != null) rows.push(['Seats', String(n('seats'))]);
  if (n('year') != null) rows.push(['Latest model year', String(n('year'))]);
  return rows;
}

/** A question is shown unless it depends on another answer of the form that is (still) something else. */
export const visible = (q: Question, answers: Record<string, string>) =>
  !q.when || Object.entries(q.when).every(([k, ids]) => !!answers[k] && ids.includes(answers[k]));

/** Every shown question has an answer → Continue can be pressed. */
export const complete = (step: Step, answers: Record<string, string>) =>
  !!step.form && step.form.questions.filter(q => visible(q, answers)).every(q => !!answers[q.key]);

/** Only the answers to questions still shown (a hidden one was answered, then its condition changed). */
export const shownAnswers = (step: Step, answers: Record<string, string>) =>
  Object.fromEntries((step.form?.questions ?? []).filter(q => visible(q, answers) && answers[q.key]).map(q => [q.key, answers[q.key]]));

/** Charging stops on the longest trip, in words. */
export function tripText(t: { km: number; stops: number; minutes_per_stop?: number | null }): string {
  if (t.stops === 0) return `${t.km.toLocaleString('en-GB')} km without stopping to charge`;
  const each = t.minutes_per_stop ? ` of about ${t.minutes_per_stop} min` : '';
  return `${t.km.toLocaleString('en-GB')} km with ${t.stops} charging stop${t.stops === 1 ? '' : 's'}${each}`;
}

const WORDS: Record<string, string> = {
  cash: 'Pay in full', loan: 'Car loan', lease: 'Leasing', home: 'At home', work: 'At work', none: 'No charger',
  petrol: 'Petrol', diesel: 'Diesel', unknown: 'not known yet', undecided: 'Not decided yet', varies: 'It varies', from_km: 'worked out from your km',
};

/** A saved answer as readable text: the option label we know, else the value itself. */
export function preferenceText(p: Preference): string {
  const v = p.value as Record<string, unknown> | string | number | null;
  if (v && typeof v === 'object') {
    if (v.default) return 'not known (an average is used)';
    const inner = v.value as Record<string, number> | string | number | null | undefined;
    if (inner && typeof inner === 'object') {
      if ('fuel' in inner) return WORDS[String(inner.fuel)] ?? String(inner.fuel);
      if (Object.keys(inner).length === 0) return 'No car yet';
      const { min, max } = inner;
      if (min != null && max != null) return `${min.toLocaleString('en-GB')}–${max.toLocaleString('en-GB')}`;
      if (max != null) return `up to ${max.toLocaleString('en-GB')}`;
      if (min != null) return `${min.toLocaleString('en-GB')} or more`;
    }
    if (typeof inner === 'string' || typeof inner === 'number') return BODY[String(inner)] ?? WORDS[String(inner)] ?? String(inner);
    return String(v.option ?? '');
  }
  return v == null ? '' : String(v);
}

export const preferenceLabel = (key: string) => ({
  current_car: 'Car today', fuel_spend_month: 'Fuel per month (€)', car_age: 'Age of your car (years)',
  km_per_year: 'Km per year', daily_km: 'Typical day (km)', longest_trip: 'Longest trip (km)',
  home_charging: 'Charging at night', seats_needed: 'Seats needed', payment: 'Paying', budget: 'Budget (€)',
  budget_month: 'Monthly budget (€)', body_type: 'Body type', made_in: 'Made in', range: 'Range needed', fast_charging: 'Fast charging',
} as Record<string, string>)[key] ?? key.replace(/_/g, ' ');
