import { AlertTriangle, RefreshCw } from 'lucide-react';
import { motion } from 'motion/react';
import { PageHeader } from '../components/PageHeader';
import { Button } from '../components/Button';
import { Tip } from '../components/Tip';
import { useApp } from '../hooks/AppContext';
import { useAuth } from '../hooks/AuthContext';
import { useLang } from '../hooks/usePrefs';
import { formatBytes, formatDate } from '../lib/format';
import { goTo, goToAdmin } from '../lib/router';

const item = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 380, damping: 32 } } };

export function Dashboard() {
  const { t, lang } = useLang();
  const { stats, scan, scanning, busy } = useApp();
  const { isAdmin } = useAuth();
  if (!stats) return null;

  const blocked = busy !== null || !stats.plexConfigured;
  const busyText = busy === 'deletion' ? t.dashboard.busyDeletion : busy ? t.dashboard.busyScan : '';

  const tile = (label: string, value: string, sub: string, page: 'candidates' | 'logs' | 'whitelist', valueClass = 'text-[26px]') => (
    <motion.button variants={item} type="button" className="card clickable" onClick={() => goTo(page)}>
      <div className="text-xs muted">{label}</div>
      <div className={`${valueClass} font-semibold mt-1`}>{value}</div>
      <div className="text-xs muted mt-0.5">{sub}</div>
    </motion.button>
  );

  return (
    <div>
      <PageHeader
        title={t.dashboard.title}
        subtitle={t.dashboard.subtitle}
        actions={
          isAdmin && (
          <Tip label={busyText} enabled={busyText !== ''} side="bottom" asName={false}>
            <Button
              variant="primary"
              data-hint="scan"
              loading={scanning}
              aria-disabled={blocked && !scanning ? true : undefined}
              onClick={() => {
                if (!blocked) void scan();
              }}
              icon={<RefreshCw className="w-4 h-4" />}
            >
              {scanning ? t.dashboard.scanning : t.dashboard.scanNow}
            </Button>
          </Tip>
          )
        }
      />

      {!stats.plexConfigured && (
        <div className="card lined mb-4 !py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[var(--c-accent-text)] shrink-0" />
            <span>{t.dashboard.setupHint}</span>
          </div>
          {isAdmin && (
            <Button variant="primary" size="sm" onClick={() => goToAdmin('plex-server')}>
              {t.dashboard.goToSettings}
            </Button>
          )}
        </div>
      )}

      <motion.div
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        initial="hidden"
        animate="show"
        variants={{ show: { transition: { staggerChildren: 0.06 } } }}
        data-hint="stats"
      >
        {tile(t.dashboard.potentialSavings, formatBytes(stats.pendingBytes), `${stats.pendingCount} ${t.dashboard.pendingItems}`, 'candidates')}
        {tile(t.dashboard.freedTotal, formatBytes(stats.freedBytes), `${stats.deletedCount} ${t.dashboard.deletedItems}`, 'logs')}
        {tile(t.dashboard.protectedItems, String(stats.whitelistCount), t.nav.whitelist, 'whitelist')}
        <motion.button variants={item} type="button" className={`card text-left ${isAdmin ? 'clickable' : ''}`} onClick={() => isAdmin && goToAdmin('rules')} tabIndex={isAdmin ? 0 : -1}>
          <div className="text-xs muted">{t.dashboard.nextScan}</div>
          <div className="text-base font-semibold mt-2.5">{formatDate(stats.nextScanAt, lang, t.dashboard.never)}</div>
          <div className="text-xs muted mt-1.5">
            {t.dashboard.lastScan}: {formatDate(stats.lastScanAt, lang, t.dashboard.never)}
          </div>
        </motion.button>
      </motion.div>

      <div className="banner mt-4" data-hint="mode">
        <span className="dot" style={{ background: stats.dryRun ? 'var(--c-toggle-on)' : 'var(--c-danger)' }} />
        <div>
          <div>{stats.dryRun ? t.dashboard.dryRunActive : t.dashboard.liveModeActive}</div>
          <div className="text-xs muted">{stats.deletionMethod === 'plex' ? t.dashboard.methodPlex : t.dashboard.methodFilesystem}</div>
        </div>
      </div>
    </div>
  );
}
