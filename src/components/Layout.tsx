import clsx from 'clsx';
import { BarChart3, Compass, LogOut, Menu, Moon, PanelLeft, Plus, Shield, Sun, User, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router';
import { isActivated, isAdmin, useAuth, useMe } from '@/auth/AuthContext';
import { ChatHistory } from './ChatHistory';

type Item = { to: string; label: string; icon: ReactNode; end?: boolean };

function useStored(key: string, initial: boolean) {
  const [v, setV] = useState(() => {
    try { const s = localStorage.getItem(key); return s == null ? initial : s === '1'; } catch { return initial; }
  });
  useEffect(() => { try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* ignore */ } }, [key, v]);
  return [v, setV] as const;
}

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try { localStorage.setItem('agency.theme', dark ? 'dark' : 'light'); } catch { /* ignore */ }
  }, [dark]);
  return [dark, () => setDark(d => !d)] as const;
}

/** App frame: a sidebar (new chat, screens, recent chats, account) + one content column.
 *  Tablet/desktop: the sidebar is always there (collapsible to an icon rail). Phone: a top bar + the sidebar as a drawer. */
export function Layout() {
  const me = useMe();
  const [collapsed, setCollapsed] = useStored('agency.sidebar.collapsed', false);
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => setDrawer(false), [location.pathname]);   // a tap in the drawer closes it
  // the chat lays out its own full-height column; every other screen gets the padded page container
  const home = useMatch('/');
  const conversation = useMatch('/c/:conversationId');
  const isChat = (!!home && isActivated(me)) || !!conversation;

  return (
    <div className="flex min-h-dvh bg-surface text-ink">
      {/* tablet/desktop sidebar */}
      <aside className={clsx('sticky top-0 hidden h-dvh shrink-0 border-r border-line bg-sidebar transition-[width] duration-200 md:flex md:flex-col',
        collapsed ? 'w-14' : 'w-72')} aria-label="Sidebar">
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(c => !c)} />
      </aside>

      {/* phone drawer */}
      {drawer && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-black/30" aria-label="Close menu" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[85%] max-w-xs flex-col bg-sidebar pt-[env(safe-area-inset-top)] shadow-[var(--shadow-lift)]">
            <Sidebar onClose={() => setDrawer(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* phone top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-line bg-surface/90 px-2 pt-[env(safe-area-inset-top)] backdrop-blur md:hidden">
          <IconButton label="Menu" onClick={() => setDrawer(true)}><Menu className="size-5" /></IconButton>
          <Link to="/" className="mx-auto"><Brand /></Link>
          {isActivated(me)
            ? <IconButton label="New chat" onClick={() => navigate('/')}><Plus className="size-5" /></IconButton>
            : <span className="size-10" />}
        </header>
        <main className={clsx('min-w-0 flex-1', !isChat && 'mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 md:py-8')}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function Sidebar({ collapsed, onToggle, onClose }: { collapsed?: boolean; onToggle?: () => void; onClose?: () => void }) {
  const me = useMe();
  const { logout } = useAuth();
  const [dark, toggleTheme] = useTheme();
  const navigate = useNavigate();
  const chat = useMatch('/c/:conversationId');
  const active = isActivated(me);
  const items: Item[] = [
    ...(active ? [
      { to: '/advisor', label: 'Advisor', icon: <Compass className="size-[18px]" /> },
      { to: '/usage', label: 'Usage', icon: <BarChart3 className="size-[18px]" /> },
    ] : []),
    { to: '/account', label: 'Account', icon: <User className="size-[18px]" /> },
    ...(isAdmin(me) ? [{ to: '/admin', label: 'Admin', icon: <Shield className="size-[18px]" /> }] : []),
  ];

  return (
    <div className="flex h-full flex-col">
      <div className={clsx('flex h-14 shrink-0 items-center gap-1 px-2', collapsed ? 'justify-center' : 'justify-between')}>
        {!collapsed && <Link to="/" className="px-2"><Brand /></Link>}
        {onToggle && (
          <IconButton label={collapsed ? 'Open sidebar' : 'Close sidebar'} onClick={onToggle}><PanelLeft className="size-[18px]" /></IconButton>
        )}
        {onClose && <IconButton label="Close menu" onClick={onClose}><X className="size-5" /></IconButton>}
      </div>

      <nav className="space-y-0.5 px-2" aria-label="Main">
        {active && (
          <button type="button" onClick={() => navigate('/')} title={collapsed ? 'New chat' : undefined}
            className={clsx('group flex h-10 w-full items-center gap-2.5 rounded-lg px-2 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/5',
              collapsed && 'justify-center')}>
            <span className="inline-flex size-7 items-center justify-center rounded-full bg-brand text-white transition group-hover:scale-105">
              <Plus className="size-4" />
            </span>
            {!collapsed && 'New chat'}
          </button>
        )}
        {items.map(i => (
          <NavLink key={i.to} to={i.to} end={i.end} title={collapsed ? i.label : undefined} className={({ isActive }) => clsx(
            'flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition',
            collapsed && 'justify-center',
            isActive ? 'bg-black/[0.06] font-medium text-ink dark:bg-white/10' : 'text-ink/80 hover:bg-black/5 dark:hover:bg-white/5',
          )}>{i.icon}{!collapsed && i.label}</NavLink>
        ))}
      </nav>

      {active && !collapsed ? (
        <div className="mt-4 flex min-h-0 flex-1 flex-col">
          <h2 className="px-4 pb-1 text-xs font-medium text-muted">Recents</h2>
          <ChatHistory activeId={chat?.params.conversationId} />
        </div>
      ) : <div className="flex-1" />}

      <div className={clsx('flex shrink-0 items-center gap-1 border-t border-line p-2', collapsed && 'flex-col')}>
        <Link to="/account" title={me.email} className={clsx('flex min-w-0 items-center gap-2.5 rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/5', !collapsed && 'flex-1')}>
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-medium text-surface">
            {(me.profile?.first_name ?? me.email).slice(0, 1).toUpperCase()}
          </span>
          {!collapsed && (
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-medium">{me.profile ? `${me.profile.first_name} ${me.profile.last_name}` : me.email}</span>
              <span className="block truncate text-xs text-muted">{me.plan_display_name}{isAdmin(me) ? ' · admin' : ''}</span>
            </span>
          )}
        </Link>
        <IconButton label={dark ? 'Light mode' : 'Dark mode'} onClick={toggleTheme}>{dark ? <Sun className="size-4" /> : <Moon className="size-4" />}</IconButton>
        <IconButton label="Sign out" onClick={logout}><LogOut className="size-4" /></IconButton>
      </div>
    </div>
  );
}

export function Brand({ big }: { big?: boolean }) {
  return (
    <span className={clsx('flex items-center gap-2 font-serif tracking-tight text-ink', big ? 'text-3xl' : 'text-xl')}>
      <Logo className={big ? 'size-8' : 'size-6'} />
      <span>agency</span>
    </span>
  );
}

/** Own mark: two stacked cards in clay. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--color-brand)" />
      <rect x="7" y="7" width="8" height="18" rx="2.5" fill="#fff" />
      <rect x="18" y="7" width="7" height="11" rx="2.5" fill="#fff" fillOpacity=".8" />
    </svg>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-black/5 hover:text-ink dark:hover:bg-white/5">
      {children}
    </button>
  );
}
