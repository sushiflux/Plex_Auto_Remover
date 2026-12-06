import { useState } from 'react';
import { getActiveLang, tr } from '../../i18n';
import { RefreshCw } from 'lucide-react';
import { api } from '../../api/endpoints';
import { ChannelBadge } from '../../components/AboutDialog';
import { Button } from '../../components/Button';
import { ChoiceList } from '../../components/ChoiceList';
import { SettingsCard } from '../../components/SettingsCard';
import { useApp } from '../../hooks/AppContext';
import { useSettings } from '../../hooks/SettingsContext';
import { useNotices } from '../../hooks/useNotices';
import { useLang } from '../../hooks/usePrefs';
import { fill } from '../../lib/format';
import { renderNotice } from '../../lib/notices';
import type { UpdateCheckResult } from '../../types';

/** The failed check's reason in the UI language (the German text is the fallback). */
function checkErrorText(info: UpdateCheckResult): string {
  const { t, lang } = { t: tr(), lang: getActiveLang() };
  return info.errorNotice ? renderNotice(info.errorNotice, lang, t) : (info.error ?? '');
}

export function Updates() {
  const { t, lang } = useLang();
  const { draft, update } = useSettings();
  const { meta, updateInfo, setUpdateInfo } = useApp();
  const notify = useNotices();
  const [checking, setChecking] = useState(false);

  const check = async () => {
    setChecking(true);
    try {
      const res = await api.updates(true);
      setUpdateInfo(res);
      if (res.error) notify.error(t.updates.checkFailed, new Error(checkErrorText(res)));
    } catch (err) {
      notify.error(t.updates.checkFailed, err);
    } finally {
      setChecking(false);
    }
  };

  return (
    <SettingsCard
      title={t.updates.title}
      className="max-w-3xl"
      headAction={
        <Button variant="outline" size="sm" loading={checking} icon={<RefreshCw className="w-4 h-4" />} onClick={() => void check()}>
          {t.updates.check}
        </Button>
      }
    >
      <div className="field-label">{t.updates.channel}</div>
      <ChoiceList
        data-hint="up-channel"
        ariaLabel={t.updates.channel}
        value={draft.updateChannel}
        onChange={(v) => update({ updateChannel: v })}
        choices={[
          { id: 'release', title: t.updates.release, description: t.updates.releaseDesc },
          { id: 'beta', title: t.updates.beta, description: t.updates.betaDesc, badge: <ChannelBadge channel="beta" /> },
          { id: 'nightly', title: t.updates.nightly, description: t.updates.nightlyDesc, badge: <ChannelBadge channel="nightly" /> },
        ]}
      />

      <div className="mt-4 rounded-[var(--r-control)] border border-[var(--c-border)] bg-[var(--c-surface-alt)] p-4 text-[13px] space-y-1 min-h-[112px]" aria-live="polite">
        <div className="muted">
          {t.updates.current}: <span className="mono text-[var(--c-text)]">{meta?.displayVersion ?? '-'}</span>
        </div>
        {updateInfo?.error && (
          <div className="font-medium text-[var(--c-danger-text)] [overflow-wrap:anywhere]">
            {t.updates.checkFailed}: {updateInfo.errorNotice ? renderNotice(updateInfo.errorNotice, lang, t) : updateInfo.error}
          </div>
        )}
        {updateInfo && !updateInfo.error && (
          <>
            {updateInfo.updateAvailable && updateInfo.latestVersion ? (
              <>
                <div className="font-semibold text-[var(--c-accent-text)]">{fill(t.updates.available, { version: updateInfo.latestVersion })}</div>
                <div className="muted">{fill(t.updates.unraidSteps, { tag: updateInfo.dockerTag })}</div>
                {updateInfo.releaseUrl && (
                  <a href={updateInfo.releaseUrl} target="_blank" rel="noopener noreferrer" className="link inline-block">
                    {t.updates.notes} ↗
                  </a>
                )}
              </>
            ) : (
              <div className="muted">{t.updates.upToDate}</div>
            )}
          </>
        )}
      </div>
    </SettingsCard>
  );
}
