import { useState } from 'react';
import { CheckCircle2, MinusCircle, Undo2 } from 'lucide-react';
import { api } from '../../api/endpoints';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { SegmentedTabs } from '../../components/SegmentedTabs';
import { SettingsCard } from '../../components/SettingsCard';
import { useApp } from '../../hooks/AppContext';
import { useSettings } from '../../hooks/SettingsContext';
import { useNotices } from '../../hooks/useNotices';
import { useLang } from '../../hooks/usePrefs';

export function Discord() {
  const { t } = useLang();
  const { draft, update, errors, serverErrors, rules, discordConfigured } = useSettings();
  const { confirm } = useApp();
  const notify = useNotices();
  const [testing, setTesting] = useState(false);

  const typed = draft.discordWebhookUrl.trim();
  const canTest = !errors.discordWebhookUrl && (typed !== '' || (discordConfigured && !draft.clearDiscordWebhook));

  const test = async () => {
    if (!canTest) return;
    setTesting(true);
    try {
      await api.testWebhook(typed);
      notify.ok(t.discord.sent);
    } catch (err) {
      notify.error(t.discord.testFailed, err);
    } finally {
      setTesting(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: t.discord.confirmRemoveTitle,
      message: t.discord.confirmRemoveMsg,
      confirmLabel: t.discord.confirmRemoveAction,
      cancelLabel: t.candidates.cancel,
      destructive: true,
    });
    if (ok) update({ clearDiscordWebhook: true, discordWebhookUrl: '' });
  };

  const state = draft.clearDiscordWebhook ? 'clear' : discordConfigured ? 'set' : 'none';

  return (
    <SettingsCard title={t.discord.title} className="max-w-3xl">
      {/* Webhook state: one reserved line, text and icon change inside it. */}
      <div className="flex items-center justify-between gap-3 flex-wrap min-h-[44px] mb-2">
        <div className={`flex items-center gap-2 text-[13px] font-medium ${state === 'set' ? 'text-[var(--c-success)]' : state === 'clear' ? 'text-[var(--c-accent-text)]' : 'muted'}`}>
          {state === 'set' ? <CheckCircle2 className="w-4 h-4" /> : <MinusCircle className="w-4 h-4" />}
          {state === 'set' ? t.discord.stateConfigured : state === 'clear' ? t.discord.statePendingClear : t.discord.stateNone}
        </div>
        {state === 'set' && (
          <Button variant="danger" size="sm" onClick={() => void remove()}>
            {t.discord.remove}
          </Button>
        )}
        {state === 'clear' && (
          <Button variant="outline" size="sm" icon={<Undo2 className="w-4 h-4" />} onClick={() => update({ clearDiscordWebhook: false })}>
            {t.discord.undoRemove}
          </Button>
        )}
      </div>

      <Field
        label={state === 'set' ? t.discord.webhookReplace : t.discord.webhookNew}
        type="url"
        inputMode="url"
        mono
        value={draft.discordWebhookUrl}
        placeholder="https://discord.com/api/webhooks/…"
        disabled={state === 'clear'}
        onChange={(v) => update({ discordWebhookUrl: v })}
        rule={rules.webhook}
        serverError={serverErrors.discordWebhookUrl}
      />
      <Field
        label={t.discord.publicUrl}
        type="url"
        inputMode="url"
        value={draft.appPublicUrl}
        placeholder="http://tower.local:8080"
        onChange={(v) => update({ appPublicUrl: v })}
        rule={rules.publicUrl}
        serverError={serverErrors.appPublicUrl}
      />

      <div className="field-label">{t.discord.language}</div>
      <SegmentedTabs
        mode="choice"
        ariaLabel={t.discord.language}
        value={draft.notificationLanguage}
        onChange={(v) => update({ notificationLanguage: v })}
        items={[
          { id: 'de', label: 'Deutsch' },
          { id: 'en', label: 'English' },
        ]}
      />

      <div className="mt-5 flex items-center gap-3 flex-wrap">
        <Button variant="outline" data-hint="dc-test" loading={testing} aria-disabled={!canTest || undefined} onClick={() => void test()}>
          {t.discord.test}
        </Button>
        <span className="muted text-[13px] min-h-[20px]">{canTest ? '' : t.discord.testNeedsWebhook}</span>
      </div>
    </SettingsCard>
  );
}
