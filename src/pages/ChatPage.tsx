import clsx from 'clsx';
import { ArrowUp, Bot, ChevronDown, Paperclip, Sparkles, Square, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import Markdown, { type Components } from 'react-markdown';
import { apiUrl } from '@/config';
import remarkGfm from 'remark-gfm';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { api, unwrap, type Schemas } from '@/api/client';
import { streamChat, type ChatEvent } from '@/api/chatStream';
import { messageOf } from '@/api/errors';
import { CONVERSATIONS_KEY } from '@/components/ChatHistory';
import { Logo } from '@/components/Layout';
import { ThinkingBubble } from '@/components/Thinking';
import { Alert, Spinner, type LabelColor } from '@/components/ui';
import { num, usd } from '@/lib/format';
import { acceptPictures, loadPrivatePicture, MAX_PICTURES, pick, uploadPicture, type Picked } from '@/lib/pictures';

type Turn = {
  id: string;
  prompt: string | null;
  topic?: string;
  status?: string;
  answer: string | null;
  tokens?: number;
  cost?: number;
  models?: ModelUse[];
  pictures?: SentPic[];
  requestId?: string;   // from the stream's `done` event (or the history) → 👍/👎
  feedback?: number | null;
  error?: string;
  done: boolean;
};

/** A picture in the user's bubble: a local preview (just sent) or a stored one (history, loaded with the token). */
type SentPic = { key: string; url?: string; path?: string; description?: string | null };

type ModelUse = { model: string; calls?: number };

/** Pure: a markdown image src → URL we may load, or null. Only pictures stored by our API are shown — an answer can
 *  never make the browser load a third-party address (no tracking / data leaks through image links). */
export function safeImageSrc(src: unknown, base: string = apiUrl): string | null {
  return typeof src === 'string' && /^\/api\/v1\/images\/[0-9a-f]{64}$/.test(src) ? base + src : null;
}

const MD_COMPONENTS: Components = {
  img: ({ src, alt }) => {
    const url = safeImageSrc(src);
    if (!url) return null;
    return (
      <a href={url} target="_blank" rel="noreferrer" className="my-2 block w-fit" title="Open full size">
        <img src={url} alt={alt ?? ''} loading="lazy"
             className="max-h-72 max-w-full rounded-lg border border-line bg-surface object-contain shadow-sm" />
      </a>
    );
  },
};
const COLORS: LabelColor[] = ['green', 'yellow', 'purple', 'orange', 'blue', 'red'];

/** Pure: the `models` of a usage event → [{ model, calls }] (ignores anything malformed). */
export function modelsOf(v: unknown): ModelUse[] {
  return Array.isArray(v) ? v.filter(m => m && typeof m.model === 'string').map(m => ({ model: m.model, calls: Number(m.calls) || 1 })) : [];
}
const newSession = () => crypto.randomUUID().replace(/-/g, '').slice(0, 24);

export default function ChatPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const topics = useQuery({ queryKey: ['topics'], queryFn: () => unwrap(api.GET('/api/v1/topics')) });
  const quota = useQuery({ queryKey: QUOTA_KEY, queryFn: () => unwrap(api.GET('/api/v1/auth/me')) });
  const [topic, setTopic] = useState<string | null>(null); // null = auto-route
  const [turns, setTurns] = useState<Turn[]>([]);
  const [prompt, setPrompt] = useState('');
  // chats started on this page or already loaded: never fetched again (a refetch would clobber a streaming answer)
  const known = useRef(new Set<string>());
  const [session, setSession] = useState(() => {
    if (conversationId) return conversationId;  // opened by address (reload, link) → still fetched below
    const s = newSession(); known.current.add(s); return s;
  });
  const [title, setTitle] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked[]>([]);   // chosen, NOT uploaded yet (that happens on Send)
  const [pickNote, setPickNote] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const busy = turns.some(t => !t.done);

  // open a conversation from the history (not the one this page just started)
  const opened = useQuery({
    queryKey: ['conversation', conversationId],
    enabled: !!conversationId && !known.current.has(conversationId),
    queryFn: () => unwrap(api.GET('/api/v1/conversations/{conversation_id}', { params: { path: { conversation_id: conversationId! } } })),
  });
  useEffect(() => {
    if (!conversationId) { if (turns.length) reset(false); return; }
    if (conversationId === session) return;
    abort.current?.abort();
  }, [conversationId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const c = opened.data;
    if (!c || c.id !== conversationId) return;
    known.current.add(c.id);
    setSession(c.id);
    setTitle(c.title);
    setTurns(c.messages.map(m => ({
      id: m.request_id, prompt: m.prompt, answer: m.answer, topic: m.topic, done: true,
      pictures: (m.images ?? []).map(i => ({ key: i.id, path: i.path, description: i.description })),
      requestId: m.request_id, feedback: m.feedback_score,
      tokens: m.total_tokens, cost: m.cost_usd, models: (m.models ?? []).map(model => ({ model })), error: m.status === 'success' || m.status === 'running' ? undefined : `This answer ended with: ${m.status}`,
    })));
  }, [opened.data, conversationId]);

  const colorOf = (t?: string) => COLORS[Math.max(0, (topics.data ?? []).findIndex(x => x.topic === t)) % COLORS.length];
  const nameOf = (t?: string | null) => topics.data?.find(x => x.topic === t)?.display_name ?? t ?? '';

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns]);

  const update = (id: string, f: (t: Turn) => Turn) => setTurns(ts => ts.map(t => (t.id === id ? f(t) : t)));

  async function addFiles(files: File[]) {
    const { take, note } = acceptPictures(picked.length, files);
    setPickNote(note);
    if (!take.length) return;
    try {
      const fresh = await pick(take.map(i => files[i]));
      setPicked(p => [...p, ...fresh].slice(0, MAX_PICTURES));
    } catch {
      setPickNote('Could not read this picture — try a JPEG or PNG');
    }
  }
  const unpick = (key: string) => setPicked(p => {
    p.filter(x => x.key === key).forEach(x => URL.revokeObjectURL(x.url));
    return p.filter(x => x.key !== key);
  });
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); addFiles(files); }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault(); setDragging(false);
    if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]);
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const pics = picked;
    const text = prompt.trim() || (pics.length ? (pics.length > 1 ? 'What is in these pictures?' : 'What is in this picture?') : '');
    if (!text || busy) return;
    const id = crypto.randomUUID();
    const first = turns.length === 0;
    // shown at once from the browser's own copy; the upload runs while the assistant is "thinking"
    setTurns(ts => [...ts, { id, prompt: text, answer: '', done: false, status: pics.length ? 'Looking at your picture' : 'Thinking',
      pictures: pics.map(p => ({ key: p.key, url: p.url })) }]);
    setPrompt(''); setPicked([]); setPickNote(null);
    if (first) { setTitle(text.length > 80 ? `${text.slice(0, 80)}…` : text); navigate(`/c/${session}`, { replace: !conversationId }); }
    abort.current = new AbortController();
    const on = (ev: ChatEvent) => {
      if (ev.type === 'routed') update(id, t => ({ ...t, topic: ev.topic }));
      else if (ev.type === 'status') update(id, t => ({ ...t, status: ev.content }));
      else if (ev.type === 'token') update(id, t => ({ ...t, answer: (t.answer ?? '') + ev.content, status: undefined }));
      else if (ev.type === 'usage') update(id, t => ({ ...t, tokens: Number(ev.data.total_tokens ?? 0), cost: Number(ev.data.cost_usd ?? 0), models: modelsOf(ev.data.models) }));
      else if (ev.type === 'error') update(id, t => ({ ...t, error: ev.content || 'The assistant failed' }));
      else if (ev.type === 'done') update(id, t => ({ ...t, done: true, status: undefined, requestId: typeof ev.data.request_id === 'string' ? ev.data.request_id : undefined }));
    };
    try {
      const signal = abort.current.signal;
      const imageIds = await Promise.all(pics.map(p => uploadPicture(p.blob, session, signal)));
      await streamChat({ prompt: text, session_id: session, topic, image_ids: imageIds }, on, signal);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') update(id, t => ({ ...t, error: messageOf(err) }));
    } finally {
      update(id, t => ({ ...t, done: true, status: undefined }));
      qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY }); // the history shows it / moves it to the top
      qc.invalidateQueries({ queryKey: QUOTA_KEY });          // questions left today
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };

  function reset(go = true) {
    abort.current?.abort();
    const s = newSession(); known.current.add(s);
    setTurns([]); setTitle(null); setSession(s);
    if (go) navigate('/');
  }

  const loading = !!conversationId && !known.current.has(conversationId) && opened.isPending;
  const empty = !loading && !opened.error && turns.length === 0;

  const composer = (
    <form onSubmit={send} onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}
      className={clsx('rounded-2xl bg-panel p-2.5 shadow-[var(--shadow-lift)] transition focus-within:shadow-[0_6px_24px_-6px_rgb(31_30_27/0.18),0_0_0_1px_var(--color-line)]',
        dragging && 'ring-2 ring-brand')}>
      {dragging && <p className="px-2 pb-1 text-sm font-medium text-brand">Drop the picture to add it</p>}
      {picked.length > 0 && (
        <ul className="flex gap-2 px-1 pb-2" aria-label="Pictures to send">
          {picked.map(p => (
            <li key={p.key} className="relative">
              <img src={p.url} alt={p.name} className="size-16 rounded-lg border border-line object-cover" />
              <button type="button" onClick={() => unpick(p.key)} aria-label={`Remove ${p.name}`}
                className="absolute -right-1.5 -top-1.5 inline-flex size-5 items-center justify-center rounded-full bg-ink text-surface shadow">
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {pickNote && <p className="px-2 pb-1 text-xs text-danger" role="status">{pickNote}</p>}
      <label htmlFor="prompt" className="sr-only">Your question</label>
      <textarea
        id="prompt" rows={1} value={prompt} onChange={e => setPrompt(e.target.value)} onKeyDown={onKey} onPaste={onPaste}
        placeholder={empty ? 'How can I help you today?' : topic ? `Reply to ${nameOf(topic)}…` : 'Reply…'}
        className="block max-h-60 min-h-12 w-full resize-none bg-transparent px-2 pt-1.5 text-base text-ink outline-none placeholder:text-muted field-sizing-content"
      />
      <div className="flex items-center gap-1.5">
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden
          onChange={e => { addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <button type="button" onClick={() => fileInput.current?.click()} disabled={picked.length >= MAX_PICTURES}
          aria-label="Add a picture" title={`Add a picture (or paste / drop one) — up to ${MAX_PICTURES}`}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-line text-muted hover:bg-black/5 hover:text-ink disabled:opacity-40 dark:hover:bg-white/5">
          <Paperclip className="size-4" />
        </button>
        <AssistantPicker topics={topics.data ?? []} value={topic} onChange={setTopic} />
        {busy ? (
          <button type="button" onClick={() => abort.current?.abort()} aria-label="Stop"
            className="inline-flex size-9 items-center justify-center rounded-lg bg-ink text-surface"><Square className="size-3.5 fill-current" /></button>
        ) : (
          <button type="submit" disabled={!prompt.trim() && picked.length === 0} aria-label="Send"
            className="inline-flex size-9 items-center justify-center rounded-lg bg-brand text-white transition hover:bg-brand-strong disabled:opacity-40"><ArrowUp className="size-[18px]" /></button>
        )}
      </div>
    </form>
  );

  if (empty) {
    return (
      <div className="mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-2xl flex-col justify-center px-4 py-10 md:min-h-dvh">
        <h1 className="mb-8 flex items-center justify-center gap-3 text-center font-serif text-3xl text-ink sm:text-[40px]">
          <Logo className="size-8 shrink-0 sm:size-9" /> {greeting()}
        </h1>
        {composer}
        <QuestionsLeft me={quota.data} />
        <Empty onPick={setPrompt} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-3xl flex-col px-4 md:min-h-dvh">
      {title && (
        <div className="sticky top-14 z-10 -mx-4 bg-surface/90 px-4 py-3 backdrop-blur md:top-0">
          <h1 className="truncate text-center text-sm font-medium text-ink" title={title}>{title}</h1>
        </div>
      )}

      <div className="flex-1 space-y-6 pb-6 pt-4" aria-live="polite">
        {loading && <Spinner label="Opening the conversation" />}
        {opened.error && <Alert>{messageOf(opened.error)}</Alert>}
        {turns.map(t => (
          <div key={t.id} className="space-y-5">
            <div className={clsx('ml-auto w-fit max-w-[85%] animate-[fadein_.25s_ease] rounded-2xl bg-bubble px-4 py-2.5',
              t.prompt === null ? 'italic text-muted' : 'text-ink')}>
              {t.pictures && t.pictures.length > 0 && <PictureStrip pictures={t.pictures} />}
              <p className="whitespace-pre-wrap">{t.prompt ?? 'Question text removed after the retention period'}</p>
            </div>
            {!t.answer && !t.error && !t.done ? (
              <ThinkingBubble step={t.status !== 'Thinking' ? t.status : undefined} />
            ) : (
              <article className="group animate-[fadein_.25s_ease]">
                {t.topic && (
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted">
                    <span className={clsx('size-2 rounded-full', `bg-label-${colorOf(t.topic)}`)} />{nameOf(t.topic)}
                  </div>
                )}
                {t.answer ? (
                  <div className={clsx('prose-answer text-ink', !t.done && 'streaming')}>
                    <Markdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>{t.answer}</Markdown>
                  </div>
                ) : t.done && !t.error && <p className="text-sm italic text-muted">Answer text removed after the retention period</p>}
                {t.error && <div className="mt-2"><Alert>{t.error}</Alert></div>}
                {t.done && t.tokens != null && (
                  <AnswerFooter models={t.models} tokens={t.tokens} cost={t.cost}
                    rate={t.requestId && !t.error ? <Rating session={session} turn={t} onRated={f => update(t.id, x => ({ ...x, feedback: f }))} /> : null} />
                )}
              </article>
            )}
          </div>
        ))}
        <div ref={bottom} />
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 bg-gradient-to-t from-surface from-70% to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
        {composer}
        <p className="mt-2 text-center text-[11px] text-muted">
          Assistants can be wrong — check the sources they cite.{' '}
          {quota.data && questionsLeftText(quota.data)}
        </p>
      </div>
    </div>
  );
}

const QUOTA_KEY = ['me-quota'];

/** Pure: "12 of 20 questions left today" · null when the account has no limit. */
export function questionsLeftText(me: Pick<Schemas['Me'], 'daily_question_limit' | 'questions_today'>): string | null {
  const limit = me.daily_question_limit;
  if (limit == null) return null;
  const left = Math.max(0, limit - (me.questions_today ?? 0));
  return left === 0
    ? `You've used today's ${limit} questions — new ones after 00:00 UTC.`
    : `${left} of ${limit} question${limit === 1 ? '' : 's'} left today.`;
}

function QuestionsLeft({ me }: { me?: Schemas['Me'] }) {
  const text = me && questionsLeftText(me);
  return text ? <p className="mt-2 text-center text-xs text-muted">{text}</p> : null;
}

function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 5 ? 'Up late?' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

type Topic = { topic: string; display_name: string; description?: string | null; entitled: boolean };

/** Which assistant answers: Auto (the gateway routes) or one the plan includes. Sits in the composer. */
function AssistantPicker({ topics, value, onChange }: { topics: Topic[]; value: string | null; onChange: (t: string | null) => void }) {
  return (
    <label className="relative ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted hover:bg-black/5 hover:text-ink dark:hover:bg-white/5">
      <Sparkles className="size-3.5" aria-hidden />
      <span className="sr-only">Assistant</span>
      <select value={value ?? ''} onChange={e => onChange(e.target.value || null)}
        className="max-w-44 cursor-pointer appearance-none truncate bg-transparent pr-4 text-sm text-ink outline-none field-sizing-content [&>option]:bg-panel">
        <option value="">Auto</option>
        {topics.map(t => (
          <option key={t.topic} value={t.topic} disabled={!t.entitled}>{t.display_name}{t.entitled ? '' : ' (not in your plan)'}</option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 size-3.5" aria-hidden />
    </label>
  );
}

/** Pictures in the user's bubble. Just sent: the browser's own copy. From the history: loaded with the token
 *  (only the owner may see them). The description is what the assistants got. */
function PictureStrip({ pictures }: { pictures: SentPic[] }) {
  return (
    <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">
      {pictures.map(p => <SentPicture key={p.key} pic={p} />)}
    </div>
  );
}

function SentPicture({ pic }: { pic: SentPic }) {
  const [src, setSrc] = useState(pic.url ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (pic.url || !pic.path) return;
    const ctl = new AbortController();
    let made: string | null = null;
    loadPrivatePicture(pic.path, ctl.signal)
      .then(u => { if (ctl.signal.aborted) URL.revokeObjectURL(u); else { made = u; setSrc(u); setFailed(false); } })
      .catch(() => { if (!ctl.signal.aborted) setFailed(true); });   // a cancelled load is not a missing picture
    return () => { ctl.abort(); if (made) URL.revokeObjectURL(made); };
  }, [pic.url, pic.path]);
  const label = pic.description ? `Your picture — the assistant saw: ${pic.description}` : 'Your picture';
  if (failed) return <span className="inline-flex size-24 items-center justify-center rounded-lg bg-black/5 p-1 text-center text-[11px]">Picture deleted</span>;
  if (!src) return <span className="size-24 animate-pulse rounded-lg bg-black/5" aria-label="Loading picture" />;
  return (
    <a href={src} target="_blank" rel="noreferrer" title={label}>
      <img src={src} alt={label} className="size-24 rounded-lg border border-line object-cover sm:size-28" />
    </a>
  );
}

/** 👍 / 👎 under an answer. A rating becomes a test-case candidate (Admin → Quality); 👎 can say what was wrong. */
function Rating({ session, turn, onRated }: { session: string; turn: Turn; onRated: (score: number) => void }) {
  const [asking, setAsking] = useState(false);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);
  const rate = useMutation({
    mutationFn: (body: { score: -1 | 0 | 1; comment?: string }) => unwrap(api.POST('/api/v1/conversations/{conversation_id}/messages/{request_id}/feedback', {
      params: { path: { conversation_id: session, request_id: turn.requestId! } }, body,
    })),
    onSuccess: (_, body) => { onRated(body.score); if (body.comment) { setSent(true); setAsking(false); } },
  });
  const score = turn.feedback ?? 0;
  const click = (s: -1 | 1) => {
    const next = score === s ? 0 : s;        // click again = take it back
    rate.mutate({ score: next });
    setAsking(next === -1); setSent(false);
  };
  const btn = (s: -1 | 1, Icon: typeof ThumbsUp, label: string) => (
    <button type="button" onClick={() => click(s)} aria-pressed={score === s} aria-label={label} title={label} disabled={rate.isPending}
      className={clsx('inline-flex size-7 items-center justify-center rounded-md transition hover:bg-black/5 dark:hover:bg-white/5',
        score === s ? (s === 1 ? 'text-green-600' : 'text-red-500') : 'text-muted')}>
      <Icon className={clsx('size-4', score === s && 'fill-current')} />
    </button>
  );
  return (
    <span className="flex flex-wrap items-center gap-0.5">
      {btn(1, ThumbsUp, 'Good answer')}{btn(-1, ThumbsDown, 'Bad answer')}
      {asking && (
        <form className="ml-1 flex items-center gap-1" onSubmit={e => { e.preventDefault(); if (comment.trim()) rate.mutate({ score: -1, comment: comment.trim() }); }}>
          <label htmlFor={`why-${turn.id}`} className="sr-only">What was wrong?</label>
          <input id={`why-${turn.id}`} autoFocus value={comment} onChange={e => setComment(e.target.value)} maxLength={500}
            placeholder="What was wrong? (optional)" className="h-7 w-52 rounded-md border border-line bg-surface px-2 text-xs text-ink" />
          <button type="submit" className="h-7 rounded-md bg-brand px-2 text-xs font-medium text-white">Send</button>
        </form>
      )}
      {sent && <span className="ml-1 text-green-600">Thanks — noted</span>}
      {rate.error && <span className="ml-1 text-red-500">{messageOf(rate.error)}</span>}
      <span aria-hidden className="mx-1">·</span>
    </span>
  );
}

/** Under every answer: which model(s) answered, tokens, cost. */
function AnswerFooter({ models = [], tokens, cost, rate }: { models?: ModelUse[]; tokens: number; cost?: number; rate?: ReactNode }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      {rate}
      {models.length > 0 && (
        <span className="flex flex-wrap items-center gap-1" title="Models that wrote this answer (via the model gateway)">
          <Bot className="size-3.5" aria-label="Answered by" />
          {models.map(m => (
            <span key={m.model} className="rounded-md bg-bubble px-1.5 py-0.5 font-mono text-[11px] text-ink">
              {m.model}{m.calls && m.calls > 1 ? ` ×${m.calls}` : ''}
            </span>
          ))}
          <span aria-hidden>·</span>
        </span>
      )}
      <span>{num(tokens)} tokens · {usd(cost)}</span>
    </div>
  );
}

const EXAMPLES = [
  'Range and battery of the 2024 Hyundai Ioniq 5 in Germany?',
  'Cheapest Sony WH-1000XM5 in France right now?',
  'Is Apple stock expensive compared to its peers?',
];

function Empty({ onPick }: { onPick: (s: string) => void }) {
  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap justify-center gap-2">
        {EXAMPLES.map(x => (
          <button key={x} type="button" onClick={() => onPick(x)}
            className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-left text-sm text-ink/80 transition hover:border-muted/40 hover:bg-panel hover:text-ink">
            {x}
          </button>
        ))}
      </div>
      <p className="text-center text-xs text-muted">
        EV data: electricity prices <a className="underline" href="https://ec.europa.eu/eurostat" target="_blank" rel="noreferrer">Eurostat</a> ·
        fuel prices <a className="underline" href="https://energy.ec.europa.eu/data-and-analysis/weekly-oil-bulletin_en" target="_blank" rel="noreferrer">EU Weekly Oil Bulletin</a> ·
        car specs <a className="underline" href="https://github.com/KilowattApp/open-ev-data" target="_blank" rel="noreferrer">Open EV Data</a> (MIT) · anything else is checked on its source page.
      </p>
    </div>
  );
}
