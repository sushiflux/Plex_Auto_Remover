import { AlertTriangle } from 'lucide-react';
import { ChoiceList } from '../../components/ChoiceList';
import { SettingsCard } from '../../components/SettingsCard';
import { ToggleRow } from '../../components/ToggleRow';
import { useSettings } from '../../hooks/SettingsContext';
import { useLang } from '../../hooks/usePrefs';

export function Deletion() {
  const { t } = useLang();
  const { draft, update } = useSettings();
  const needsMapping = draft.deletionMethod === 'filesystem' && draft.pathMappings.every((r) => r.plexPrefix.trim() === '' && r.localPrefix.trim() === '');

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
      <SettingsCard title={t.deletion.methodTitle}>
        <ChoiceList
          data-hint="del-method"
          ariaLabel={t.deletion.methodTitle}
          value={draft.deletionMethod}
          onChange={(v) => update({ deletionMethod: v })}
          choices={[
            { id: 'plex', title: t.deletion.methodPlex, description: t.deletion.methodPlexDesc },
            { id: 'filesystem', title: t.deletion.methodFiles, description: t.deletion.methodFilesDesc },
          ]}
        />
        {/* Reserved line: the hint about a missing mapping takes no room from anything below. */}
        <div className="min-h-[40px] pt-2 text-[13px] text-[var(--c-accent-text)] flex gap-1.5" aria-live="polite">
          {needsMapping && (
            <>
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{t.deletion.filesNeedMapping}</span>
            </>
          )}
        </div>
      </SettingsCard>

      <SettingsCard>
        <div data-hint="del-dry">
          <ToggleRow title={t.deletion.dryRun} description={t.deletion.dryRunDesc} checked={draft.dryRun} onChange={(v) => update({ dryRun: v })} />
        </div>
        <ToggleRow title={t.deletion.autoDelete} description={t.deletion.autoDeleteDesc} checked={draft.autoDeleteOnScan} onChange={(v) => update({ autoDeleteOnScan: v })} />
        <ToggleRow title={t.deletion.emptyFolders} description={t.deletion.emptyFoldersDesc} checked={draft.deleteEmptyFolders} onChange={(v) => update({ deleteEmptyFolders: v })} />
      </SettingsCard>
    </div>
  );
}
