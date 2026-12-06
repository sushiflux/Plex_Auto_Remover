import type { ComponentType } from 'react';
import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Button } from '../../components/Button';
import { SegmentedTabs } from '../../components/SegmentedTabs';
import { SubmitAttemptContext } from '../../components/Field';
import { useSettings, useSettingsReady } from '../../hooks/SettingsContext';
import { useLang } from '../../hooks/usePrefs';
import { ADMIN_SECTIONS, goToAdmin, type AdminSection } from '../../lib/router';
import { Deletion } from './Deletion';
import { Discord } from './Discord';
import { PathMapping } from './PathMapping';
import { PlexServer } from './PlexServer';
import { PlexUsers } from './PlexUsers';
import { Rules } from './Rules';
import { Updates } from './Updates';
import { Activity } from './Activity';
import { Users } from './Users';

/**
 * Tab registry in display order (see ADMIN_SECTIONS in lib/router.ts): Benutzer first, Aktivitätsprotokoll last.
 * `saves: false` marks tabs that save each action immediately and so show no Save button.
 */
const TABS: Record<AdminSection, { Component: ComponentType; saves: boolean }> = {
  users: { Component: Users, saves: false },
  'plex-users': { Component: PlexUsers, saves: false },
  'plex-server': { Component: PlexServer, saves: true },
  rules: { Component: Rules, saves: true },
  deletion: { Component: Deletion, saves: true },
  paths: { Component: PathMapping, saves: true },
  discord: { Component: Discord, saves: true },
  updates: { Component: Updates, saves: true },
  activity: { Component: Activity, saves: false },
};

export function Administration({ section }: { section: AdminSection }) {
  const ready = useSettingsReady();
  if (!ready) return null;
  return <AdministrationReady section={section} />;
}

function AdministrationReady({ section }: { section: AdminSection }) {
  const { t } = useLang();
  const { dirty, saving, save, submitted } = useSettings();
  const { Component, saves } = TABS[section];

  return (
    <SubmitAttemptContext.Provider value={submitted}>
      <PageHeader
        sticky
        title={t.admin.title}
        subtitle={t.admin.subtitle}
        actions={
          saves ? (
            <>
              {/* Both status texts share one grid cell, so the button never moves when the state changes. */}
              <span className="hidden sm:grid text-xs font-medium text-right" aria-live="polite">
                <span style={{ gridArea: '1 / 1' }} className={dirty ? 'text-[var(--c-accent-text)]' : 'invisible'}>
                  {t.admin.unsaved}
                </span>
                <span style={{ gridArea: '1 / 1' }} className={`inline-flex items-center justify-end gap-1 text-[var(--c-success)] ${dirty ? 'invisible' : ''}`}>
                  <Check className="w-3.5 h-3.5" />
                  {t.admin.allSaved}
                </span>
              </span>
              <Button variant="primary" data-hint="save" loading={saving} onClick={() => void save()}>
                {t.admin.save}
              </Button>
            </>
          ) : undefined
        }
      />

      <SegmentedTabs
        className="mb-5"
        data-hint="tabs"
        ariaLabel={t.admin.tabsLabel}
        value={section}
        onChange={(id) => goToAdmin(id)}
        items={ADMIN_SECTIONS.map((id) => ({ id, label: t.admin.tabs[id] }))}
      />

      <motion.div key={section} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
        <Component />
      </motion.div>
    </SubmitAttemptContext.Provider>
  );
}
