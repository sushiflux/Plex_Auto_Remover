import { Field } from '../../components/Field';
import { ChoiceList } from '../../components/ChoiceList';
import { SettingsCard } from '../../components/SettingsCard';
import { ToggleRow } from '../../components/ToggleRow';
import { useApp } from '../../hooks/AppContext';
import { useSettings } from '../../hooks/SettingsContext';
import { useLang } from '../../hooks/usePrefs';
import { LIMITS } from '../../lib/rules';

export function Rules() {
  const { t } = useLang();
  const { draft, update, serverErrors, rules } = useSettings();
  const { libraries } = useApp();

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
      <SettingsCard>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4" data-hint="rule-days">
          <Field
            label={t.rules.inactivityDays}
            inputMode="numeric"
            value={draft.inactivityDays}
            onChange={(v) => update({ inactivityDays: v })}
            rule={rules.integerRange(LIMITS.inactivityDays.min, LIMITS.inactivityDays.max)}
            serverError={serverErrors.inactivityDays}
            help={t.rules.inactivityHelp}
          />
          <Field
            label={t.rules.scanIntervalDays}
            inputMode="numeric"
            value={draft.scanIntervalDays}
            onChange={(v) => update({ scanIntervalDays: v })}
            rule={rules.integerRange(LIMITS.scanIntervalDays.min, LIMITS.scanIntervalDays.max)}
            serverError={serverErrors.scanIntervalDays}
            help={t.rules.scanIntervalHelp}
          />
        </div>
        <div className="field-label mt-2">{t.rules.protectionTitle}</div>
        <ChoiceList
          data-hint="rule-protection"
          ariaLabel={t.rules.protectionTitle}
          value={draft.protectionRule}
          onChange={(v) => update({ protectionRule: v })}
          choices={[
            { id: 'any', title: t.rules.protectionAny, description: t.rules.protectionAnyDesc },
            { id: 'allSeen', title: t.rules.protectionAll, description: t.rules.protectionAllDesc },
          ]}
        />
      </SettingsCard>

      <div className="space-y-4">
        <SettingsCard>
          <ToggleRow title={t.rules.protectInProgress} description={t.rules.protectInProgressDesc} checked={draft.protectInProgress} onChange={(v) => update({ protectInProgress: v })} />
          <ToggleRow title={t.rules.perUserState} description={t.rules.perUserStateDesc} checked={draft.perUserStateEnabled} onChange={(v) => update({ perUserStateEnabled: v })} />
          <ToggleRow title={t.rules.watchlist} description={t.rules.watchlistDesc} checked={draft.watchlistProtection} onChange={(v) => update({ watchlistProtection: v })} />
        </SettingsCard>

        <SettingsCard title={t.rules.librariesTitle} description={t.rules.librariesHelp}>
          {libraries.length === 0 ? (
            <p className="muted text-[13px]">{t.rules.librariesEmpty}</p>
          ) : (
            <div className="flex flex-wrap gap-x-5">
              {libraries.map((lib) => {
                const excluded = draft.excludedLibraries.includes(lib.key);
                return (
                  <label key={lib.key} className="inline-flex items-center gap-2.5 min-h-11 cursor-pointer">
                    <input
                      type="checkbox"
                      className="w-[18px] h-[18px] accent-[var(--c-accent-fill)]"
                      checked={excluded}
                      onChange={(e) =>
                        update({
                          excludedLibraries: e.target.checked ? [...draft.excludedLibraries, lib.key] : draft.excludedLibraries.filter((k) => k !== lib.key),
                        })
                      }
                    />
                    <span>{lib.title}</span>
                  </label>
                );
              })}
            </div>
          )}
        </SettingsCard>
      </div>
    </div>
  );
}
