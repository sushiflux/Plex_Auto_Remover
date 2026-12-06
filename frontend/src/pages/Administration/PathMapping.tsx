import { ArrowRight, Plus, X } from 'lucide-react';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { SettingsCard } from '../../components/SettingsCard';
import { Tip } from '../../components/Tip';
import { useSettings } from '../../hooks/SettingsContext';
import { useLang } from '../../hooks/usePrefs';
import { LIMITS, mappingRowErrors } from '../../lib/rules';
import { fill } from '../../lib/format';

export function PathMapping() {
  const { t } = useLang();
  const { draft, update, serverErrors, rules } = useSettings();
  const rows = draft.pathMappings;
  const setRow = (i: number, patch: Partial<(typeof rows)[number]>) => update({ pathMappings: rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)) });

  return (
    <SettingsCard
      title={t.paths.title}
      description={t.paths.hint}
      headAction={
        <Button
          variant="outline"
          size="sm"
          data-hint="path-add"
          icon={<Plus className="w-4 h-4" />}
          aria-disabled={rows.length >= LIMITS.mappingMax || undefined}
          onClick={() => {
            if (rows.length < LIMITS.mappingMax) update({ pathMappings: [...rows, { plexPrefix: '', localPrefix: '' }] });
          }}
        >
          {t.paths.add}
        </Button>
      }
    >
      {serverErrors.paths && <p className="text-[13px] text-[var(--c-danger-text)] font-medium mb-2">{serverErrors.paths}</p>}
      {rows.length === 0 ? (
        <p className="muted text-[13px]">{t.paths.empty}</p>
      ) : (
        <div className="space-y-1">
          {rows.map((rule, i) => {
            const err = mappingRowErrors(rule, rules, t);
            return (
              <div key={i} className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] gap-x-3 items-start" role="group" aria-label={fill(t.paths.rule, { n: i + 1 })}>
                <Field
                  label={t.paths.plexPrefix}
                  mono
                  value={rule.plexPrefix}
                  placeholder="/data/movies"
                  onChange={(v) => setRow(i, { plexPrefix: v })}
                  rule={() => err.plex}
                />
                <ArrowRight className="hidden md:block w-4 h-4 muted mt-[34px]" aria-hidden="true" />
                <Field
                  label={t.paths.localPrefix}
                  mono
                  value={rule.localPrefix}
                  placeholder="/media/movies"
                  onChange={(v) => setRow(i, { localPrefix: v })}
                  rule={() => err.local}
                />
                <Tip label={fill(t.paths.remove, { n: i + 1 })}>
                  <button type="button" className="icon-btn md:mt-[22px] !text-[var(--c-danger-text)]" onClick={() => update({ pathMappings: rows.filter((_, idx) => idx !== i) })}>
                    <X className="w-4 h-4" />
                  </button>
                </Tip>
              </div>
            );
          })}
        </div>
      )}
    </SettingsCard>
  );
}
