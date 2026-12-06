import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, KeyRound, LogOut, Palette, Smartphone, User } from 'lucide-react';
import { Tip } from './Tip';
import { useAuth } from '../hooks/AuthContext';
import { useLang } from '../hooks/usePrefs';
import { goToAccount, useRoute, type AccountSection } from '../lib/router';

/**
 * User area of the sidebar (variant A, pinned at the bottom, its own entry below "App-Administration"):
 * the name button and the sign-out icon are ONE connected group; the menu opens upwards, attached flush
 * to the group with one continuous outline. In the collapsed rail the group is the narrow vertical variant
 * and the menu flies out to the side.
 */
export function UserArea({ rail, onNavigate }: { rail: boolean; onNavigate?: () => void }) {
  const { t } = useLang();
  const { user, logout } = useAuth();
  const route = useRoute();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  if (!user) return null;
  const onAccount = route.page === 'account';
  const go = (section: AccountSection) => {
    goToAccount(section);
    setOpen(false);
    onNavigate?.();
  };
  const items: { icon: typeof User; label: string; section: AccountSection; on: boolean }[] = [
    { icon: User, label: t.auth.myAccount, section: 'password', on: false },
    { icon: KeyRound, label: t.auth.password2, section: 'password', on: onAccount && route.accountSection === 'password' },
    { icon: Smartphone, label: t.auth.twoFactor, section: '2fa', on: onAccount && route.accountSection === '2fa' },
    { icon: Palette, label: t.auth.look, section: 'look', on: onAccount && route.accountSection === 'look' },
  ];
  const role = t.account.roles[user.role];

  return (
    <div ref={ref} className={`ugw ${rail ? 'rail-g' : ''} ${open ? 'open' : ''} ${onAccount && !open ? 'cur' : ''}`} data-hint="user" data-testid="user-area">
      {open && (
        <div className="ug-menu" role="menu" aria-label={t.auth.userMenu}>
          {items.map((it, i) => (
            <button key={i} type="button" role="menuitem" className={it.on ? 'on' : ''} onClick={() => go(it.section)}>
              <it.icon className="w-4 h-4 shrink-0" />
              {it.label}
            </button>
          ))}
        </div>
      )}
      <div className="ug">
        <Tip label={`${user.userName} · ${role}`} side="right" enabled={rail}>
          <button type="button" className="ug-name" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <span className="avatar" aria-hidden="true">
              {user.userName.charAt(0).toUpperCase()}
            </span>
            {!rail && (
              <>
                <span className="tx">
                  <b>{user.userName}</b>
                  <small>{role}</small>
                </span>
                {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </>
            )}
          </button>
        </Tip>
        <span className="ug-div" />
        <Tip label={t.auth.signOut} side={rail ? 'right' : 'top'}>
          <button type="button" className="ug-out" onClick={() => void logout()}>
            <LogOut className="w-[18px] h-[18px]" />
          </button>
        </Tip>
      </div>
    </div>
  );
}
