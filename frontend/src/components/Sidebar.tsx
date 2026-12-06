import { useMemo, type ComponentType, type MouseEvent, type ReactNode } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  History,
  Info,
  LayoutDashboard,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { Logo } from './Logo';
import { Scroll } from './Scroll';
import { Tip } from './Tip';
import { UserArea } from './UserArea';
import { useApp } from '../hooks/AppContext';
import { useAuth } from '../hooks/AuthContext';
import { useLang } from '../hooks/usePrefs';
import { goTo, navigate, setDialog, useRoute, useSearch, type PageId } from '../lib/router';

interface SidebarProps {
  /** Slim icon rail (desktop, collapsed). */
  rail: boolean;
  onToggleRail?: () => void;
  /** Drawer on narrow screens: shows a close button instead of the collapse button. */
  onClose?: () => void;
}

interface NavItemProps {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  active: boolean;
  rail: boolean;
  badge?: number;
  chevron?: 'open' | 'closed';
  onGo: () => void;
  hint?: string;
}

function NavItem({ href, label, icon: Icon, active, rail, badge, chevron, onGo, hint }: NavItemProps) {
  const onClick = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onGo();
  };
  return (
    <Tip label={label} side="right" enabled={rail}>
      <a href={href} onClick={onClick} className={`nav-i ${active ? 'on' : ''}`} aria-current={active ? 'page' : undefined} data-hint={hint}>
        <Icon className="w-[18px] h-[18px] shrink-0" />
        {!rail && <span className="flex-1 truncate">{label}</span>}
        {!rail && typeof badge === 'number' && badge > 0 && <span className="nav-badge">{badge}</span>}
        {!rail && chevron && (chevron === 'open' ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />)}
      </a>
    </Tip>
  );
}

function pageHref(page: PageId): string {
  return page === 'dashboard' ? window.location.pathname : `?tab=${page}`;
}

/**
 * Sidebar variant A: tree with names (overview first, then the sections), a line, the log, and pinned at
 * the bottom two separate entries: App-Administration and the user area. Collapses to an icon rail.
 */
export function Sidebar({ rail, onToggleRail, onClose }: SidebarProps) {
  const { t, lang, theme } = useLang();
  const { isAdmin, savePreferences } = useAuth();
  const { stats, candidates, libraries } = useApp();
  const route = useRoute();
  const params = new URLSearchParams(useSearch());
  const libFilter = params.get('lib') ?? 'all';

  const go = (page: PageId, extra?: Record<string, string | null>) => () => {
    goTo(page, extra);
    onClose?.();
  };

  const candidateLibraries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of candidates) if (c.libraryTitle) counts.set(c.libraryTitle, (counts.get(c.libraryTitle) ?? 0) + 1);
    for (const lib of libraries) if (!counts.has(lib.title)) counts.set(lib.title, 0);
    return Array.from(counts.entries()).map(([title, count]) => ({ title, count }));
  }, [candidates, libraries]);

  const candidatesOpen = route.page === 'candidates' && !rail;

  const subItem = (key: string, label: string, count: number, value: string | null) => {
    const active = libFilter === (value ?? 'all');
    return (
      <button
        key={key}
        type="button"
        className={active ? 'on' : ''}
        aria-current={active ? 'true' : undefined}
        onClick={() => {
          navigate({ tab: 'candidates', lib: value });
          onClose?.();
        }}
      >
        <span className="truncate">{label}</span>
        {count > 0 && <span className="text-[11px] opacity-80">{count}</span>}
      </button>
    );
  };

  const tool = (label: string, onClick: () => void, icon: ReactNode, hint?: string) => (
    <Tip label={label} side={rail ? 'right' : 'top'}>
      <button type="button" className="icon-btn sm" onClick={onClick} data-hint={hint}>
        {icon}
      </button>
    </Tip>
  );

  return (
    <aside className={`side ${rail ? 'rail' : ''}`} aria-label={t.nav.main}>
      <div className="side-h">
        <span className="sbrand">
          <Logo size={28} />
          {!rail && <span>Plex Auto Remover</span>}
        </span>
        {!rail && onToggleRail && (
          <Tip label={t.nav.collapse}>
            <button type="button" className="icon-btn sm" onClick={onToggleRail}>
              <PanelLeftClose className="w-[18px] h-[18px]" />
            </button>
          </Tip>
        )}
        {!rail && onClose && (
          <Tip label={t.nav.closeMenu}>
            <button type="button" className="icon-btn sm" onClick={onClose}>
              <X className="w-[18px] h-[18px]" />
            </button>
          </Tip>
        )}
      </div>

      <Scroll className="flex-1 min-h-0">
        <nav className="py-2">
          <NavItem href={pageHref('dashboard')} label={t.nav.dashboard} icon={LayoutDashboard} active={route.page === 'dashboard'} rail={rail} onGo={go('dashboard')} />
          <NavItem
            href="?tab=candidates"
            label={t.nav.candidates}
            icon={Trash2}
            active={route.page === 'candidates'}
            rail={rail}
            badge={stats?.pendingCount}
            chevron={candidatesOpen ? 'open' : 'closed'}
            onGo={go('candidates')}
          />
          {candidatesOpen && (
            <div className="nav-sub" data-hint="libs">
              {subItem('all', t.candidates.allLibraries, candidates.length, null)}
              {candidateLibraries.map((lib) => subItem(lib.title, lib.title, lib.count, lib.title))}
            </div>
          )}
          <NavItem href="?tab=whitelist" label={t.nav.whitelist} icon={ShieldCheck} active={route.page === 'whitelist'} rail={rail} badge={stats?.whitelistCount} onGo={go('whitelist')} />
          <div className="my-2 border-t border-[var(--c-border)]" />
          <NavItem href="?tab=logs" label={t.nav.logs} icon={History} active={route.page === 'logs'} rail={rail} onGo={go('logs')} />
        </nav>
      </Scroll>

      <div className="side-b">
        {isAdmin && <NavItem href="?tab=admin" label={t.nav.admin} icon={Settings} active={route.page === 'admin'} rail={rail} onGo={go('admin')} hint="nav-admin" />}
        <div className={isAdmin ? 'border-t border-[var(--c-border)]' : ''}>
          <UserArea rail={rail} onNavigate={onClose} />
        </div>
        <div className="side-tools" data-hint="theme">
          {tool(theme === 'dark' ? t.common.themeLight : t.common.themeDark, () => void savePreferences({ theme: theme === 'dark' ? 'light' : 'dark' }), theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />)}
          <Tip label={t.common.language} side={rail ? 'right' : 'top'}>
            <button type="button" className="lng" onClick={() => void savePreferences({ language: lang === 'de' ? 'en' : 'de' })}>
              {lang.toUpperCase()}
            </button>
          </Tip>
          {tool(t.nav.manual, () => setDialog('manual', true), <BookOpen className="w-[18px] h-[18px]" />)}
          {tool(t.nav.about, () => setDialog('about', true), <Info className="w-[18px] h-[18px]" />)}
          {rail && onToggleRail && tool(t.nav.expand, onToggleRail, <PanelLeftOpen className="w-[18px] h-[18px]" />)}
        </div>
      </div>
    </aside>
  );
}
