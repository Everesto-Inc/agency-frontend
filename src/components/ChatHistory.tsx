import clsx from 'clsx';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, Pencil, Pin, PinOff, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, unwrap, type Schemas } from '@/api/client';
import { messageOf } from '@/api/errors';
import { Alert, Spinner } from './ui';

type Conv = Schemas['ConversationSummary'];
export const CONVERSATIONS_KEY = ['conversations'] as const;

/** Pure: group by Pinned / Today / Yesterday / Last 7 days / Older (newest first inside each group). */
export function groupConversations(items: Conv[], now = new Date()): { label: string; items: Conv[] }[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const DAY = 86_400_000;
  const groups: Record<string, Conv[]> = { Pinned: [], Today: [], Yesterday: [], 'Last 7 days': [], Older: [] };
  for (const c of items) {
    const t = new Date(c.updated_at).getTime();
    const g = c.pinned ? 'Pinned' : t >= start ? 'Today' : t >= start - DAY ? 'Yesterday' : t >= start - 6 * DAY ? 'Last 7 days' : 'Older';
    groups[g].push(c);
  }
  return Object.entries(groups).filter(([, v]) => v.length).map(([label, v]) => ({
    label, items: v.sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
  }));
}

/** The sidebar's chat history: search + one quiet row per conversation (pin / rename / delete in a menu). */
export function ChatHistory({ activeId }: { activeId?: string }) {
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: [...CONVERSATIONS_KEY, q],
    queryFn: () => unwrap(api.GET('/api/v1/conversations', { params: { query: { limit: 100, ...(q.trim() ? { q: q.trim() } : {}) } } })),
    placeholderData: prev => prev,
  });
  const groups = useMemo(() => groupConversations(list.data ?? []), [list.data]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label className="mx-2 mb-2 flex h-8 items-center gap-2 rounded-lg px-2 text-muted focus-within:bg-panel focus-within:shadow-[var(--shadow-card)] hover:bg-black/5 dark:hover:bg-white/5">
        <Search className="size-3.5 shrink-0" aria-hidden />
        <span className="sr-only">Search chats</span>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search chats" className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted" />
      </label>

      <div className="flex-1 space-y-3 overflow-y-auto px-2 pb-2">
        {list.isPending && <Spinner />}
        {list.error && <Alert>{messageOf(list.error)}</Alert>}
        {list.data?.length === 0 && (
          <p className="px-2 py-3 text-sm text-muted">{q ? 'No chat matches.' : 'Your chats will show up here.'}</p>
        )}
        {groups.map(g => (
          <section key={g.label}>
            {(groups.length > 1 || g.label === 'Pinned') && <h3 className="px-2 pb-0.5 pt-1 text-[11px] font-medium text-muted">{g.label}</h3>}
            <ul className="space-y-px">
              {g.items.map(c => <ConvRow key={c.id} c={c} active={c.id === activeId} />)}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function ConvRow({ c, active }: { c: Conv; active: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(c.title);
  const box = useRef<HTMLLIElement>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY });

  useEffect(() => {   // close the menu on a click elsewhere
    if (!menu) return;
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [menu]);

  const patch = useMutation({
    mutationFn: (body: { title?: string; pinned?: boolean }) =>
      unwrap(api.PATCH('/api/v1/conversations/{conversation_id}', { params: { path: { conversation_id: c.id } }, body })),
    onSuccess: () => { setRenaming(false); setMenu(false); refresh(); },
  });
  const del = useMutation({
    mutationFn: () => unwrap(api.DELETE('/api/v1/conversations/{conversation_id}', { params: { path: { conversation_id: c.id } } })),
    onSuccess: () => { refresh(); if (active) navigate('/'); },
  });

  const rename = (e: FormEvent) => { e.preventDefault(); if (title.trim()) patch.mutate({ title: title.trim() }); };

  return (
    <li ref={box} className="group relative">
      {renaming ? (
        <form onSubmit={rename}>
          <label className="sr-only" htmlFor={`t-${c.id}`}>Chat title</label>
          <input id={`t-${c.id}`} autoFocus value={title} maxLength={200} onChange={e => setTitle(e.target.value)}
            onKeyDown={e => e.key === 'Escape' && setRenaming(false)} onBlur={() => !patch.isPending && setRenaming(false)}
            className="h-9 w-full rounded-lg border border-brand bg-panel px-2 text-sm outline-none" />
        </form>
      ) : (
        <Link to={`/c/${c.id}`} title={c.title} aria-current={active ? 'page' : undefined}
          className={clsx('flex h-9 items-center gap-1.5 rounded-lg pl-2.5 pr-8 text-sm transition',
            active ? 'bg-black/[0.06] text-ink dark:bg-white/10' : 'text-ink/85 hover:bg-black/5 dark:hover:bg-white/5')}>
          {c.pinned && <Pin className="size-3 shrink-0 text-muted" aria-label="Pinned" />}
          <span className="truncate">{c.title}</span>
        </Link>
      )}
      {!renaming && (
        <button type="button" onClick={() => setMenu(m => !m)} aria-expanded={menu} aria-label={`Actions for ${c.title}`}
          className={clsx('absolute right-1 top-1 inline-flex size-7 items-center justify-center rounded-md text-muted hover:bg-black/5 hover:text-ink dark:hover:bg-white/10',
            !menu && !active && 'md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100')}>
          <MoreHorizontal className="size-4" />
        </button>
      )}
      {menu && !renaming && (
        <div className="card absolute right-0 top-9 z-20 w-40 p-1 shadow-[var(--shadow-lift)]" role="menu">
          <Item onClick={() => patch.mutate({ pinned: !c.pinned })}>{c.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}{c.pinned ? 'Unpin' : 'Pin'}</Item>
          <Item onClick={() => { setTitle(c.title); setRenaming(true); setMenu(false); }}><Pencil className="size-4" /> Rename</Item>
          <Item danger onClick={() => { if (confirm(`Delete "${c.title}"? Its questions and answers are erased.`)) del.mutate(); }}>
            <Trash2 className="size-4" /> Delete
          </Item>
        </div>
      )}
      {(patch.error || del.error) && <div className="p-1"><Alert>{messageOf(patch.error ?? del.error)}</Alert></div>}
    </li>
  );
}

function Item({ onClick, danger, children }: { onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onClick}
      className={clsx('flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-black/5 dark:hover:bg-white/10', danger && 'text-danger')}>
      {children}
    </button>
  );
}
