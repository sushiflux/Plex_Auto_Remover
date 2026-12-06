import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Modal } from './Modal';
import { Logo } from './Logo';
import { Scroll } from './Scroll';
import { api } from '../api/endpoints';
import { useApp } from '../hooks/AppContext';
import { useLang } from '../hooks/usePrefs';
import { setDialog } from '../lib/router';
import type { UpdateChannel } from '../types';

export function ChannelBadgeGlyph({ channel }: { channel: 'beta' | 'nightly' }) {
  const common = { viewBox: '0 0 16 16', className: 'w-3 h-3 block', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
  if (channel === 'beta') {
    return (
      <svg {...common}>
        <path d="M5.2 13.2V5.4a2.6 2.6 0 0 1 5.2-.4c0 1.4-1.1 2.4-2.8 2.6 2 .2 3.2 1.2 3.2 2.8a2.8 2.8 0 0 1-2.9 2.8c-1.1 0-2-.5-2.7-1.2" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M12.2 4.6c-1.2 2.3-2.3 6.8-5.3 6.8-2 0-3.1-1.5-3.1-3.4s1.1-3.4 3.1-3.4c2.4 0 3.3 4.1 4.4 6.1.3.5.7.7 1.1.7" />
    </svg>
  );
}

export function ChannelBadge({ channel }: { channel: UpdateChannel }) {
  if (channel === 'release') return null;
  const cls = channel === 'beta' ? 'bg-[var(--c-badge-beta-bg)] text-[var(--c-badge-beta-text)]' : 'bg-[var(--c-badge-nightly-bg)] text-[var(--c-badge-nightly-text)]';
  return (
    <span className={`inline-flex items-center justify-center w-5 h-5 rounded shrink-0 ${cls}`}>
      <ChannelBadgeGlyph channel={channel} />
    </span>
  );
}

const LICENSES: [string, string][] = [
  ['.NET / ASP.NET Core', 'MIT'],
  ['Entity Framework Core SQLite', 'MIT'],
  ['SQLite', 'Public Domain'],
  ['React & React DOM', 'MIT'],
  ['Vite', 'MIT'],
  ['TypeScript', 'Apache-2.0'],
  ['Tailwind CSS', 'MIT'],
  ['Lucide Icons', 'ISC'],
  ['Motion', 'MIT'],
  ['OverlayScrollbars', 'MIT'],
];

export function AboutDialog({ open }: { open: boolean }) {
  const { t, lang } = useLang();
  const { meta, settings, updateInfo } = useApp();
  const [viewerChannel, setViewerChannel] = useState<UpdateChannel | null>(null);
  const [licensesOpen, setLicensesOpen] = useState(false);
  const close = () => {
    setDialog('about', false);
    setLicensesOpen(false);
  };
  // Settings are admin-only. Everyone else reads the selected channel from the update check, which viewers may call.
  const known = settings?.updateChannel ?? updateInfo?.selectedChannel ?? viewerChannel;
  useEffect(() => {
    if (!open || known) return;
    let cancelled = false;
    api.updates().then((r) => !cancelled && setViewerChannel(r.selectedChannel)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, known]);
  const channel: UpdateChannel = known ?? 'release';

  return (
    <Modal open={open} onClose={close} labelledBy="about-title" className="!p-0 overflow-hidden">
      <div className="p-5 pr-16 border-b border-[var(--c-border)] flex items-center gap-3.5">
        <Logo size={44} />
        <div>
          <h2 id="about-title" className="text-base font-semibold leading-tight">
            Plex Auto Remover
          </h2>
          <p className="muted text-xs mt-1 leading-snug">{t.common.aboutTagline}</p>
        </div>
      </div>
      <Scroll className="min-h-0">
        <div className="p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between py-1.5 border-b border-[var(--c-border)]">
            <span className="muted">{t.common.version}</span>
            <span className="mono font-medium">{meta?.displayVersion ?? '-'}</span>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-[var(--c-border)]">
            <span className="muted">{t.common.aboutChannel}</span>
            <span className="flex items-center gap-1.5 font-medium">
              {!known ? '-' : channel === 'beta' ? t.updates.beta : channel === 'nightly' ? t.updates.nightly : t.updates.release}
              <ChannelBadge channel={channel} />
            </span>
          </div>
          <div className="py-1.5 border-b border-[var(--c-border)]">
            <div className="flex items-center justify-between">
              <span className="muted">{t.common.aboutLicense}</span>
              <button type="button" onClick={() => setLicensesOpen((v) => !v)} className="link inline-flex items-center gap-1" aria-expanded={licensesOpen}>
                {t.common.aboutLicenseValue}
                {licensesOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
            {licensesOpen && (
              <div className="mt-2.5 p-3 rounded-[var(--r-control)] bg-[var(--c-bg)] border border-[var(--c-border)] space-y-1.5">
                <div className="font-semibold text-[11px] pb-1">{t.common.aboutThirdPartyTitle}</div>
                {LICENSES.map(([pkg, lic]) => (
                  <div key={pkg} className="flex items-center justify-between text-[11px] muted">
                    <span>{pkg}</span>
                    <span className="mono text-[var(--c-text)]">{lic}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center justify-between py-1.5">
            <span className="muted">{t.common.aboutRepo}</span>
            <a href="https://github.com/sushiflux/Plex_Auto_Remover" target="_blank" rel="noopener noreferrer" className="link">
              sushiflux/Plex_Auto_Remover ↗
            </a>
          </div>
        </div>
      </Scroll>
      <div className="px-5 py-3.5 bg-[var(--c-surface-alt)] border-t border-[var(--c-border)] text-xs muted text-center">
        {lang === 'de' ? 'Mit ' : 'Made with '}
        <span style={{ color: 'var(--c-success)' }}>♥</span>
        {lang === 'de' ? ' gemacht' : ''}
      </div>
    </Modal>
  );
}

