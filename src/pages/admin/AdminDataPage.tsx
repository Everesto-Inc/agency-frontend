import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Search, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, unwrap, type Schemas } from '@/api/client';
import { messageOf } from '@/api/errors';
import { AdminTabs } from '@/components/AdminTabs';
import { Alert, Board, BoardHeader, Button, Card, Input, Label, List, Metric, Spinner, type LabelColor } from '@/components/ui';
import { entityName, fieldLabel, valueLabel } from '@/lib/advisor';
import { dateTime, num } from '@/lib/format';

type Fact = Schemas['FactOut'];
const KIND: Record<string, { label: string; color: LabelColor }> = {
  official: { label: 'official', color: 'green' }, open_data: { label: 'open data', color: 'blue' },
  maker: { label: 'maker site', color: 'purple' }, web: { label: 'web', color: 'orange' },
};
const STATUS: Record<string, LabelColor> = { verified: 'green', needs_review: 'yellow', rejected: 'red' };
const FIELDS = ['price_fr', 'body_type', 'seats', 'factory_country'];

/** Admin → Data: catalogue facts found by data enrichment — approve what the quote proves, reject the rest. */
export default function AdminDataPage() {
  const queue = useQuery({ queryKey: ['admin-data-queue'], queryFn: () => unwrap(api.GET('/api/v1/admin/data/queue')), refetchInterval: 30_000 });
  const review = useQuery({ queryKey: ['admin-data-review'], queryFn: () => unwrap(api.GET('/api/v1/admin/data/review', { params: { query: { limit: 100 } } })) });
  const c = queue.data?.counts ?? {};
  return (
    <>
      <BoardHeader title="Data" sub="Catalogue facts filled by data enrichment — every value with its source and the exact quote it came from." />
      <AdminTabs />
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="Waiting for review" value={num(review.data?.length ?? 0)} sub="used only once approved" />
        <Metric label="Queued look-ups" value={num(c.queued ?? 0)} sub={`${num(c.running ?? 0)} running`} />
        <Metric label="Done" value={num(c.done ?? 0)} />
        <Metric label="Failed" value={num(c.failed ?? 0)} sub="nothing found or no proof" />
      </div>
      {(queue.error || review.error) && <Alert>{messageOf(queue.error ?? review.error)}</Alert>}
      <Board>
        <List title="Waiting for review" count={review.data?.length} className="md:w-[30rem]">
          {review.isPending && <Spinner />}
          {review.data?.length === 0 && <Card><p className="text-sm text-muted">Nothing to review.</p></Card>}
          {review.data?.map(f => <ReviewCard key={f.id} fact={f} />)}
        </List>
        <List title="Look up an item" className="md:w-[34rem]"><LookupCard /></List>
      </Board>
    </>
  );
}

function SourceLine({ f }: { f: Fact }) {
  const k = KIND[f.source_kind] ?? { label: f.source_kind, color: 'blue' as LabelColor };
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <Label color={k.color}>{k.label}</Label>
      <a className="inline-flex items-center gap-1 underline" href={f.source_url} target="_blank" rel="noreferrer noopener">
        {f.source_name}<ExternalLink className="size-3" aria-hidden />
      </a>
      <span className="text-muted">· {dateTime(f.retrieved_at)}</span>
    </div>
  );
}

function ReviewCard({ fact: f }: { fact: Fact }) {
  const qc = useQueryClient();
  const decide = useMutation({
    mutationFn: (decision: 'verified' | 'rejected') => unwrap(api.POST('/api/v1/admin/data/facts/{fact_id}/review',
      { params: { path: { fact_id: f.id! } }, body: { decision } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-data-review'] }),
  });
  return (
    <Card labels={['yellow']}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{entityName(f.entity)}</span>
        <span className="text-xs text-muted">{fieldLabel(f.field)}</span>
      </div>
      <div className="mt-1 text-lg font-bold">{valueLabel(f.field, f.value)}</div>
      <blockquote className="mt-2 border-l-4 border-line pl-2 text-sm italic">“{f.quote}”</blockquote>
      <div className="mt-2"><SourceLine f={f} /></div>
      {decide.error && <div className="mt-2"><Alert>{messageOf(decide.error)}</Alert></div>}
      <div className="mt-3 flex gap-2">
        <Button className="flex-1" onClick={() => decide.mutate('verified')} busy={decide.isPending && decide.variables === 'verified'}>
          <ThumbsUp className="size-4" /> The quote proves it
        </Button>
        <Button variant="subtle" className="flex-1 bg-black/5 dark:bg-white/10" onClick={() => decide.mutate('rejected')}
          busy={decide.isPending && decide.variables === 'rejected'}><ThumbsDown className="size-4" /> Reject</Button>
      </div>
    </Card>
  );
}

function LookupCard() {
  const [entity, setEntity] = useState('');
  const [asked, setAsked] = useState<string | null>(null);
  const facts = useQuery({
    queryKey: ['admin-data-facts', asked], enabled: !!asked,
    queryFn: () => unwrap(api.GET('/api/v1/admin/data/facts', { params: { query: { domain: 'ev', entity: asked! } } })),
  });
  const enqueue = useMutation({
    mutationFn: (field: string) => unwrap(api.POST('/api/v1/admin/data/enqueue', { body: { domain: 'ev', entity: asked!, field } })),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); setAsked(entity.trim() || null); enqueue.reset(); };

  return (
    <Card labels={['blue']}>
      <form onSubmit={submit} className="flex items-end gap-2">
        <div className="flex-1"><Input label="Make | model" placeholder="Kia|EV3" value={entity} onChange={e => setEntity(e.target.value)}
          hint="As in the catalogue, make and model separated by |" /></div>
        <Button type="submit" className="mb-6"><Search className="size-4" /> Show</Button>
      </form>
      {facts.isFetching && <Spinner />}
      {facts.error && <Alert>{messageOf(facts.error)}</Alert>}
      {facts.data && (
        facts.data.length === 0 ? <p className="text-sm text-muted">No facts stored for {entityName(asked!)} yet.</p> : (
          <ul className="space-y-2">
            {facts.data.map(f => (
              <li key={f.id} className="rounded-lg border border-line p-2 text-sm">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold">{fieldLabel(f.field)}:</span> <span>{valueLabel(f.field, f.value)}</span>
                  <Label color={STATUS[f.status] ?? 'blue'}>{f.status.replace('_', ' ')}</Label>
                  {f.current && <Label color="green">in use</Label>}
                </div>
                <p className="mt-1 text-xs italic text-muted">“{f.quote}”</p>
                <div className="mt-1"><SourceLine f={f} /></div>
              </li>
            ))}
          </ul>
        ))}
      {asked && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="mb-2 text-xs text-muted">Look this up at the next enrichment run:</p>
          <div className="flex flex-wrap gap-1.5">
            {FIELDS.map(f => (
              <Button key={f} variant="subtle" className="min-h-8 bg-black/5 px-3 dark:bg-white/10" onClick={() => enqueue.mutate(f)}
                busy={enqueue.isPending && enqueue.variables === f}>{fieldLabel(f)}</Button>
            ))}
          </div>
          {enqueue.isSuccess && <div className="mt-2"><Alert tone="ok">Queued: {fieldLabel(enqueue.variables!)} of {entityName(asked)}.</Alert></div>}
          {enqueue.error && <div className="mt-2"><Alert>{messageOf(enqueue.error)}</Alert></div>}
        </div>
      )}
    </Card>
  );
}
