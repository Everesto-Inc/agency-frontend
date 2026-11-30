import clsx from 'clsx';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BatteryCharging, Check, Info, Leaf, Lightbulb, Moon, RotateCcw, Route, Search, Zap } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, unwrap } from '@/api/client';
import { messageOf } from '@/api/errors';
import { Alert, BoardHeader, Button, Card, Spinner } from '@/components/ui';
import {
  co2Text, complete, euros, factRows, fieldLabel, shownAnswers, tripText, visible, type Choice, type Step, type Switch,
} from '@/lib/advisor';

const DOMAIN = 'ev';

/** Guided advisor: the switch from the car you drive today to an electric one — three short steps, then
 *  "your switch in numbers" and the cars that fit, with every assumption. */
export default function AdvisorPage() {
  const [params, setParams] = useSearchParams();
  const sid = params.get('s');
  const [step, setStep] = useState<Step | null>(null);

  const current = useQuery({
    queryKey: ['advisor', sid],
    enabled: !!sid && step?.session_id !== sid,
    queryFn: () => unwrap(api.GET('/api/v1/advisor/{domain}/sessions/{session_id}',
      { params: { path: { domain: DOMAIN, session_id: sid! } } })),
    retry: false,
  });
  useEffect(() => { if (current.data) setStep(current.data); }, [current.data]);

  const show = (s: Step) => { setStep(s); setParams({ s: s.session_id }, { replace: true }); };
  const start = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/advisor/{domain}/sessions', { params: { path: { domain: DOMAIN } } })),
    onSuccess: show,
  });
  const restart = () => { setStep(null); setParams({}, { replace: true }); start.mutate(); };

  return (
    <>
      <BoardHeader title="Your switch to electric"
        sub="From the car you drive today to the electric car that fits your life — with real numbers, not promises."
        action={step && <Button variant="light" onClick={restart} busy={start.isPending}><RotateCcw className="size-4" /> Start again</Button>} />
      <div className="mx-auto max-w-3xl space-y-4">
        {current.error && <Alert>{messageOf(current.error)} <button className="underline" onClick={restart}>Start a new one</button></Alert>}
        {start.error && <Alert>{messageOf(start.error)}</Alert>}
        {!step && !sid && <Intro onStart={() => start.mutate()} busy={start.isPending} />}
        {!step && sid && current.isPending && <Spinner />}
        {step?.kind === 'form' && <FormStep step={step} onNext={show} />}
        {step?.kind === 'result' && <ResultStep step={step} />}
      </div>
    </>
  );
}

function Intro({ onStart, busy }: { onStart: () => void; busy: boolean }) {
  const steps = [
    ['Your car today', 'What you drive and spend now — the baseline for your savings.'],
    ['How you really drive', 'Your days, your long trips, where the car sleeps.'],
    ['How you’d like to pay', 'Cash, loan or leasing, matched the way you pay.'],
  ];
  return (
    <Card className="p-6 sm:p-8">
      <h2 className="font-serif text-2xl">Is it time to leave petrol and diesel behind?</h2>
      <p className="mt-2 text-muted">
        For most drivers it already is: lower running costs, no exhaust, and a car that starts every day full.
        Three short steps show what switching means for <i>you</i> — in euros, kilometres and CO₂.
      </p>
      <ol className="mt-5 space-y-3">
        {steps.map(([t, d], i) => (
          <li key={t} className="flex gap-3">
            <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-soft font-serif text-sm text-brand">{i + 1}</span>
            <span><span className="block font-medium">{t}</span><span className="block text-sm text-muted">{d}</span></span>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-xs text-muted">
        One click per answer, “not sure” is always fine (we use an official average and say so). Answers are saved in{' '}
        <Link className="underline" to="/account">About you</Link>, so you’re never asked twice.
      </p>
      <Button className="mt-5" onClick={onStart} busy={busy}>Start — about 1 minute</Button>
    </Card>
  );
}

function FormStep({ step, onNext }: { step: Step; onNext: (s: Step) => void }) {
  const form = step.form!;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  useEffect(() => setAnswers({}), [step]);
  const send = useMutation({
    mutationFn: (skip: boolean) => unwrap(api.POST('/api/v1/advisor/{domain}/sessions/{session_id}/answers', {
      params: { path: { domain: DOMAIN, session_id: step.session_id } }, body: { answers: shownAnswers(step, answers), skip } })),
    onSuccess: onNext,
  });
  const must = form.stage === 'must_know';

  return (
    <Card className="p-5 sm:p-7">
      {must && form.steps > 1 && (
        <div className="mb-4">
          <div className="flex gap-1.5" aria-hidden>
            {Array.from({ length: form.steps }, (_, i) => (
              <span key={i} className={clsx('h-1 flex-1 rounded-full', i < form.step ? 'bg-brand' : 'bg-line')} />
            ))}
          </div>
          <p className="mt-2 text-xs font-medium text-muted">Step {form.step} of {form.steps}</p>
        </div>
      )}
      <h2 className="font-serif text-2xl">{must ? form.title : 'One more question'}</h2>
      <p className="mt-1 text-sm text-muted">{form.intro}</p>
      <div className="mt-6 space-y-6">
        {form.questions.filter(q => visible(q, answers)).map(q => (
          <fieldset key={q.key} className="animate-[fadein_.25s_ease]">
            <legend className="font-medium">{q.label}</legend>
            {q.help && <p className="mt-0.5 text-sm text-muted">{q.help}</p>}
            <div className="mt-2.5 flex flex-wrap gap-2">
              {q.options.map(o => {
                const on = answers[q.key] === o.id;
                return (
                  <button key={o.id} type="button" aria-pressed={on} onClick={() => setAnswers(a => ({ ...a, [q.key]: o.id }))}
                    className={clsx('inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 text-sm transition',
                      on ? 'border-brand bg-brand-soft text-ink' : 'border-line bg-panel text-ink/85 hover:border-muted/50 hover:text-ink')}>
                    {on && <Check className="size-4 text-brand" aria-hidden />}{o.label}
                    {o.cars != null && <span className="rounded-full bg-bubble px-2 text-xs text-muted">{o.cars} cars</span>}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      {send.error && <div className="mt-4"><Alert>{messageOf(send.error)}</Alert></div>}
      <div className="mt-7 flex flex-wrap items-center gap-2 border-t border-line pt-5">
        <Button onClick={() => send.mutate(false)} disabled={!complete(step, answers)} busy={send.isPending && !send.variables}>
          {must ? (form.step < form.steps ? 'Continue' : 'See my switch') : 'Narrow it down'}
        </Button>
        <Button variant="subtle" onClick={() => send.mutate(true)} busy={send.isPending && !!send.variables}>
          {must ? 'Skip — use averages' : `Show the ${form.candidates_left} cars`}
        </Button>
        <span className="ml-auto text-xs text-muted">{form.candidates_left} cars fit so far</span>
      </div>
    </Card>
  );
}

function ResultStep({ step }: { step: Step }) {
  const r = step.result!;
  return (
    <>
      {r.switch && <SwitchCard sw={r.switch} best={r.shortlist[0]} />}

      <h2 className="pt-2 font-serif text-2xl">
        {r.candidates_left === 0 ? 'No car fits all your answers yet'
          : `${r.candidates_left} car${r.candidates_left === 1 ? '' : 's'} fit your life — the best ${r.shortlist.length}`}
      </h2>
      {r.candidates_left === 0 && <p className="text-sm text-muted">Try <b>Start again</b> with a wider budget or fewer must-haves.</p>}

      {r.shortlist.map((c, i) => (
        <Card key={c.entity} className="p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-serif text-xl">{i + 1}. {c.name}</h3>
            {c.annual_saving_eur != null && c.annual_saving_eur > 0 ? (
              <span className="text-sm"><b className="text-ok">saves ≈ {euros(c.annual_saving_eur)}</b> <span className="text-muted">a year</span></span>
            ) : c.annual_energy_eur != null && (
              <span className="text-sm"><b>≈ {euros(c.annual_energy_eur)}</b> <span className="text-muted">a year charging at home</span></span>
            )}
          </div>
          {c.why.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted">
              {c.why.map(w => <li key={w} className="flex items-center gap-1"><Check className="size-3.5 text-ok" aria-hidden />{w}</li>)}
            </ul>
          )}
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {c.annual_energy_eur != null && (
              <Fact icon={<Zap className="size-4" />}>Home charging ≈ <b>{euros(c.annual_energy_eur)}</b> a year</Fact>
            )}
            {c.trip && <Fact icon={<Route className="size-4" />}>Your longest trip: <b>{tripText(c.trip)}</b></Fact>}
            {c.overnight_km && (
              <Fact icon={<Moon className="size-4" />}>
                One night at home adds <b>{c.overnight_km.socket} km</b> (socket) · <b>{c.overnight_km.wallbox} km</b> (wallbox)
              </Fact>
            )}
          </div>
          <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-1 border-t border-line pt-3 text-sm sm:grid-cols-2">
            {factRows(c.facts).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3"><dt className="text-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
            ))}
          </dl>
          {c.unknown.length > 0 && (
            <p className="mt-3 flex items-start gap-1.5 text-xs text-muted">
              <Search className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Not known yet: {c.unknown.map(fieldLabel).join(', ')} — we're looking it up; this car was kept rather than hidden.
            </p>
          )}
        </Card>
      ))}

      {r.assumptions.length > 0 && (
        <Card className="p-5">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-medium"><Info className="size-4" /> How these numbers are made</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">{r.assumptions.map(a => <li key={a}>{a}</li>)}</ul>
        </Card>
      )}
      <Card className="p-5">
        <p className="mb-2 text-sm font-medium">Your answers</p>
        <ul className="space-y-1 text-sm">
          {r.answers.map(a => (
            <li key={a.question} className="flex justify-between gap-3">
              <span className="text-muted">{a.question}</span>
              <span className="text-right font-medium">{a.answer}{a.source === 'profile' && <span className="ml-1 text-xs text-muted">(saved)</span>}
                {a.source === 'default' && <span className="ml-1 text-xs text-muted">(average)</span>}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">Saved answers can be changed or forgotten in <Link className="underline" to="/account">Account → About you</Link>.</p>
      </Card>
    </>
  );
}

/** "Your switch in numbers": the car today vs the best electric match. */
function SwitchCard({ sw, best }: { sw: Switch; best?: Choice }) {
  const saving = best?.annual_saving_eur;
  const tiles: { label: string; value: string; sub?: string; tone?: 'ok' }[] = [];
  if (sw.annual_fuel_eur != null) tiles.push({ label: `${sw.current} today`, value: euros(sw.annual_fuel_eur), sub: 'fuel a year' });
  if (best?.annual_energy_eur != null) tiles.push({ label: 'Electric', value: euros(best.annual_energy_eur), sub: 'home charging a year' });
  if (saving != null && saving > 0) tiles.push({ label: `Saved over ${sw.years} years`, value: euros(saving * sw.years), sub: `${euros(saving)} a year`, tone: 'ok' });
  if (sw.co2_avoided_kg) tiles.push({ label: 'Exhaust CO₂ avoided', value: co2Text(sw.co2_avoided_kg), sub: 'every year' });

  return (
    <section className="card overflow-hidden" aria-label="Your switch in numbers">
      <div className="bg-brand-soft px-5 py-4 sm:px-7">
        <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-brand"><BatteryCharging className="size-4" /> Your switch in numbers</p>
        <h2 className="mt-1 font-serif text-2xl">
          {saving != null && saving > 0
            ? <>Going electric saves you about {euros(saving)} a year.</>
            : sw.fuel ? <>Here is what going electric changes for you.</> : <>Starting electric: the lowest running costs from day one.</>}
        </h2>
      </div>
      {tiles.length > 0 && (
        <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
          {tiles.map(t => (
            <div key={t.label} className="bg-panel px-5 py-4">
              <div className="text-xs text-muted">{t.label}</div>
              <div className={clsx('mt-1 font-serif text-2xl tabular-nums', t.tone === 'ok' && 'text-ok')}>{t.value}</div>
              {t.sub && <div className="text-xs text-muted">{t.sub}</div>}
            </div>
          ))}
        </div>
      )}
      {(sw.insights ?? []).length > 0 && (
        <ul className="space-y-2.5 px-5 py-5 sm:px-7">
          {(sw.insights ?? []).map(x => (
            <li key={x} className="flex gap-2.5 text-[15px]">
              {/CO₂|exhaust/.test(x) ? <Leaf className="mt-1 size-4 shrink-0 text-ok" aria-hidden /> : <Lightbulb className="mt-1 size-4 shrink-0 text-brand" aria-hidden />}
              <span>{x}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg bg-bubble/60 px-3 py-2 text-sm">
      <span className="mt-0.5 text-muted">{icon}</span><span>{children}</span>
    </div>
  );
}
