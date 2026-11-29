import clsx from 'clsx';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Compass, Info, RotateCcw, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, unwrap } from '@/api/client';
import { messageOf } from '@/api/errors';
import { Alert, BoardHeader, Button, Card, Label, Spinner } from '@/components/ui';
import { complete, factRows, fieldLabel, type Step } from '@/lib/advisor';

const DOMAIN = 'ev';

/** Guided advisor: a few one-click forms, questions picked from the data, a transparent shortlist. */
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
      <BoardHeader title="Find your electric car"
        sub="A few one-click questions, then the cars that fit — with the reasons and every assumption."
        action={step && <Button variant="light" onClick={restart} busy={start.isPending}><RotateCcw className="size-4" /> Start again</Button>} />
      <div className="mx-auto max-w-3xl space-y-3">
        {current.error && <Alert>{messageOf(current.error)} <button className="underline" onClick={restart}>Start a new one</button></Alert>}
        {start.error && <Alert>{messageOf(start.error)}</Alert>}
        {!step && !sid && <Intro onStart={() => start.mutate()} busy={start.isPending} />}
        {!step && sid && current.isPending && <Spinner light />}
        {step?.kind === 'form' && <FormStep step={step} onNext={show} />}
        {step?.kind === 'result' && <ResultStep step={step} />}
      </div>
    </>
  );
}

function Intro({ onStart, busy }: { onStart: () => void; busy: boolean }) {
  return (
    <Card labels={['blue']}>
      <div className="flex items-start gap-3">
        <Compass className="mt-0.5 size-6 shrink-0 text-brand" aria-hidden />
        <div className="space-y-2 text-sm">
          <p className="font-semibold">Which electric car fits you — in France?</p>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li>First your budget, how much you drive and where you can charge.</li>
            <li>Then at most a few questions — only the ones that really narrow the cars down.</li>
            <li>“I don't know” is always fine: we use an average and say so.</li>
            <li>Your answers are saved in <Link className="underline" to="/account">About you</Link>, so you're never asked twice.</li>
          </ul>
          <Button onClick={onStart} busy={busy}>Start</Button>
        </div>
      </div>
    </Card>
  );
}

function FormStep({ step, onNext }: { step: Step; onNext: (s: Step) => void }) {
  const form = step.form!;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  useEffect(() => setAnswers({}), [step]);
  const send = useMutation({
    mutationFn: (skip: boolean) => unwrap(api.POST('/api/v1/advisor/{domain}/sessions/{session_id}/answers', {
      params: { path: { domain: DOMAIN, session_id: step.session_id } }, body: { answers, skip } })),
    onSuccess: onNext,
  });

  return (
    <Card labels={[form.stage === 'must_know' ? 'blue' : 'purple']}>
      <p className="mb-3 text-sm text-muted">{form.intro}</p>
      <div className="space-y-5">
        {form.questions.map(q => (
          <fieldset key={q.key}>
            <legend className="font-semibold">{q.label}</legend>
            {q.help && <p className="text-xs text-muted">{q.help}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              {q.options.map(o => {
                const on = answers[q.key] === o.id;
                return (
                  <button key={o.id} type="button" aria-pressed={on} onClick={() => setAnswers(a => ({ ...a, [q.key]: o.id }))}
                    className={clsx('inline-flex min-h-10 items-center gap-2 rounded-full border-2 px-3.5 text-sm font-medium transition',
                      on ? 'border-brand bg-brand-soft' : 'border-line hover:border-brand/60')}>
                    {on && <Check className="size-4 text-brand" aria-hidden />}{o.label}
                    {o.cars != null && <span className="rounded-full bg-black/5 px-2 text-xs text-muted dark:bg-white/10">{o.cars} cars</span>}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      {send.error && <div className="mt-3"><Alert>{messageOf(send.error)}</Alert></div>}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button onClick={() => send.mutate(false)} disabled={!complete(step, answers)} busy={send.isPending && !send.variables}>
          {form.stage === 'must_know' ? 'Continue' : 'Narrow it down'}
        </Button>
        <Button variant="subtle" onClick={() => send.mutate(true)} busy={send.isPending && !!send.variables}>
          {form.stage === 'must_know' ? 'Skip — use averages' : `Show the ${form.candidates_left} cars`}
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
      <Card labels={['green']}>
        <p className="font-semibold">{r.candidates_left === 0 ? 'No car fits all your answers.'
          : `${r.candidates_left} car${r.candidates_left === 1 ? '' : 's'} fit your answers — the best ${r.shortlist.length}:`}</p>
        {r.candidates_left === 0 && <p className="mt-1 text-sm text-muted">Try <b>Start again</b> with a wider budget or fewer must-haves.</p>}
      </Card>
      {r.shortlist.map((c, i) => (
        <Card key={c.entity} labels={[i === 0 ? 'green' : 'blue']}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold">{i + 1}. {c.name}</h2>
            {c.annual_energy_eur != null && (
              <span className="text-sm"><b>≈ €{c.annual_energy_eur.toLocaleString('en-GB')}</b> <span className="text-muted">/ year charging at home</span></span>
            )}
          </div>
          {c.why.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{c.why.map(w => <Label key={w} color="green">✓ {w}</Label>)}</div>}
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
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
        <Card labels={['yellow']}>
          <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold"><Info className="size-4" /> Assumptions</p>
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted">{r.assumptions.map(a => <li key={a}>{a}</li>)}</ul>
        </Card>
      )}
      <Card>
        <p className="mb-1 text-sm font-semibold">Your answers</p>
        <ul className="space-y-0.5 text-sm">
          {r.answers.map(a => (
            <li key={a.question} className="flex justify-between gap-3">
              <span className="text-muted">{a.question}</span>
              <span className="text-right font-medium">{a.answer}{a.source === 'profile' && <span className="ml-1 text-xs text-muted">(saved)</span>}
                {a.source === 'default' && <span className="ml-1 text-xs text-muted">(average)</span>}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">Saved answers can be changed or forgotten in <Link className="underline" to="/account">Account → About you</Link>.</p>
      </Card>
    </>
  );
}
