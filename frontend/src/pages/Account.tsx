import { useCallback, useEffect, useState } from 'react';
import { Globe, KeyRound, Moon, RotateCcw, ShieldCheck, ShieldOff, Sun } from 'lucide-react';
import { accountApi } from '../api/auth';
import { ApiError } from '../api/client';
import { Button } from '../components/Button';
import { Field, SubmitAttemptContext } from '../components/Field';
import { Modal } from '../components/Modal';
import { PasswordFields, passwordPairValid } from '../components/PasswordFields';
import { PageHeader } from '../components/PageHeader';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { SettingsCard } from '../components/SettingsCard';
import { Tip } from '../components/Tip';
import { RecoveryCodes, TwoFactorSetup } from '../components/TwoFactorSetup';
import { resetHelper } from '../helper/hints';
import { useAuth } from '../hooks/AuthContext';
import { useNotices } from '../hooks/useNotices';
import { useLang } from '../hooks/usePrefs';
import { TOTP_LENGTH, digitsRule, required } from '../lib/authRules';
import { fill } from '../lib/format';
import { closeDialog, goToAccount, openDialog, useDialogParam, useRoute, type AccountSection } from '../lib/router';
import type { AccountInfo } from '../types';

function PasswordCard() {
  const { t } = useLang();
  const { status, setStatus } = useAuth();
  const notify = useNotices();
  const [current, setCurrent] = useState('');
  const [currentError, setCurrentError] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [pwError, setPwError] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  if (!status?.user) return null;
  const userName = status.user.userName;

  const change = async () => {
    if (current === '' || !passwordPairValid(status.passwordRules, t, userName, password, repeat)) {
      setSubmitted(true);
      window.setTimeout(() => document.querySelector<HTMLElement>('[data-invalid] input')?.focus(), 0);
      return;
    }
    setBusy(true);
    try {
      setStatus(await accountApi.changePassword(current, password));
      setCurrent('');
      setPassword('');
      setRepeat('');
      setSubmitted(false);
      notify.ok(t.account.passwordChanged);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_current_password') setCurrentError(t.account.badCurrent);
      else if (err instanceof ApiError && (err.field === 'newPassword' || err.code.startsWith('password_'))) setPwError(err.displayMessage);
      // Wrong current passwords count toward the lockout; once it is reached the answer says so specifically.
      else if (err instanceof ApiError && err.code === 'account_locked') notify.error(t.account.lockedHeadline, err);
      else notify.error(t.account.passwordFailed, err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SubmitAttemptContext.Provider value={submitted}>
      <SettingsCard title={t.account.passwordTitle} className="max-w-xl">
        <div data-hint="acct-password">
          <PasswordFields
            idPrefix="acct"
            rules={status.passwordRules}
            userName={userName}
            current={{ value: current, onChange: (v) => { setCurrent(v); setCurrentError(''); }, serverError: currentError }}
            newLabel={t.account.newPassword}
            repeatLabel={t.account.repeatPassword}
            value={password}
            onChange={(v) => {
              setPassword(v);
              setPwError('');
            }}
            repeat={repeat}
            onRepeat={setRepeat}
            serverError={pwError}
            onEnter={() => void change()}
          />
        </div>
        <Button variant="primary" loading={busy} onClick={() => void change()}>
          {t.account.changePassword}
        </Button>
      </SettingsCard>
    </SubmitAttemptContext.Provider>
  );
}

// ---------- two-factor ----------

type TfaDialog = 'recovery' | 'disable2fa';

function PasswordCodeDialog({ kind, onDone }: { kind: TfaDialog; onDone: () => void }) {
  const { t } = useLang();
  const { setStatus } = useAuth();
  const notify = useNotices();
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const disable = kind === 'disable2fa';
  const codeOk = code.length === TOTP_LENGTH && /^\d+$/.test(code);
  const valid = password !== '' && (!disable || codeOk);

  const submit = async () => {
    if (!valid) {
      setSubmitted(true);
      return;
    }
    setBusy(true);
    try {
      if (disable) {
        setStatus(await accountApi.twoFactorDisable(password, code));
        notify.ok(t.account.disabledDone);
        onDone();
      } else {
        setCodes((await accountApi.recoveryCodes(password)).recoveryCodes);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_current_password') setPasswordError(t.account.badCurrent);
      else if (err instanceof ApiError && err.code === 'invalid_two_factor_code') setCodeError(t.account.badCode);
      else if (err instanceof ApiError && err.code === 'account_locked') notify.error(t.account.lockedHeadline, err);
      else if (err instanceof ApiError && err.code === 'two_factor_enforced') {
        // Enforcement was switched on meanwhile: say so, close the dialog and reload so the button shows its lock.
        notify.error(t.account.enforcedHeadline, err);
        onDone();
      } else notify.error(disable ? t.account.disableFailed : t.account.regenerateFailed, err);
    } finally {
      setBusy(false);
    }
  };

  const title = disable ? t.account.disableTitle : codes ? t.account.newCodesTitle : t.account.regenerateTitle;
  return (
    <Modal open onClose={onDone} lockDismiss={codes !== null} role="alertdialog" labelledBy="pcd-title" describedBy="pcd-desc" initialFocus={undefined}>
      <h2 id="pcd-title" className="text-lg font-semibold pr-12">
        {title}
      </h2>
      {codes ? (
        <div className="mt-3">
          <RecoveryCodes codes={codes} title={t.account.newCodesTitle} />
          <div className="flex justify-end mt-4">
            <Button variant="primary" onClick={onDone}>
              {t.account.codesDone}
            </Button>
          </div>
        </div>
      ) : (
        <SubmitAttemptContext.Provider value={submitted}>
          <p id="pcd-desc" className="mt-2 mb-4 text-sm muted">
            {disable ? t.account.disableText : t.account.regenerateText}
          </p>
          <Field
            label={t.account.confirmPassword}
            type="password"
            revealable
            autoComplete="current-password"
            value={password}
            onChange={(v) => {
              setPassword(v);
              setPasswordError('');
            }}
            rule={required(t)}
            serverError={passwordError}
            onEnter={() => void submit()}
          />
          {disable && (
            <Field
              label={t.account.codeLabel}
              inputMode="numeric"
              codeStyle
              maxLength={TOTP_LENGTH}
              autoComplete="one-time-code"
              value={code}
              onChange={(v) => {
                setCode(v);
                setCodeError('');
              }}
              rule={required(t, digitsRule(t))}
              serverError={codeError}
              help={code !== '' && code.length < TOTP_LENGTH && !/\D/.test(code) ? `${code.length} / ${TOTP_LENGTH}` : undefined}
              onEnter={() => void submit()}
            />
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={onDone}>
              {t.account.cancel}
            </Button>
            <Button variant={disable ? 'danger-fill' : 'primary'} loading={busy} onClick={() => void submit()}>
              {disable ? t.account.disableAction : t.account.regenerateAction}
            </Button>
          </div>
        </SubmitAttemptContext.Provider>
      )}
    </Modal>
  );
}

function TwoFactorCard({ info, reload }: { info: AccountInfo; reload: () => Promise<void> }) {
  const { t } = useLang();
  const { refreshStatus } = useAuth();
  const notify = useNotices();
  const { dialog } = useDialogParam();
  // The account response carries the instance-wide enforcement for every role.
  const enforced = info.enforce2Fa === true;

  if (!info.twoFactorEnabled) {
    return (
      <SettingsCard
        title={t.account.tfaTitle}
        className="max-w-2xl"
        headAction={
          <span className="chip n">
            <ShieldOff className="w-3.5 h-3.5" />
            {t.account.tfaOff}
          </span>
        }
      >
        <div data-hint="acct-2fa">
          <TwoFactorSetup
            onFinished={() => {
              notify.ok(t.account.tfaEnabledNote);
              void reload();
              void refreshStatus();
            }}
          />
        </div>
      </SettingsCard>
    );
  }

  return (
    <SettingsCard
      title={t.account.tfaTitle}
      className="max-w-2xl"
      headAction={
        <span className="chip ok">
          <ShieldCheck className="w-3.5 h-3.5" />
          {t.account.tfaOn}
        </span>
      }
    >
      <div data-hint="acct-2fa">
        <p className="muted mb-1">{t.account.tfaIntro}</p>
        <p className="text-[13px] font-medium mb-4">{fill(t.account.recoveryRemaining, { n: info.recoveryCodesRemaining })}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" icon={<RotateCcw className="w-4 h-4" />} onClick={() => openDialog('recovery')}>
            {t.account.regenerate}
          </Button>
          <Tip label={t.account.enforcedReason} enabled={enforced} side="bottom" asName={false}>
            <Button variant="danger" aria-disabled={enforced || undefined} icon={<ShieldOff className="w-4 h-4" />} onClick={() => !enforced && openDialog('disable2fa')}>
              {t.account.disable}
            </Button>
          </Tip>
        </div>
      </div>
      {(dialog === 'recovery' || dialog === 'disable2fa') && (
        <PasswordCodeDialog
          kind={dialog}
          onDone={() => {
            closeDialog();
            void reload();
          }}
        />
      )}
    </SettingsCard>
  );
}

// ---------- appearance ----------

function LookCard() {
  const { t, lang, theme } = useLang();
  const { savePreferences } = useAuth();
  const notify = useNotices();
  return (
    <SettingsCard title={t.account.lookTitle} className="max-w-xl">
      <div data-hint="acct-look" className="space-y-4">
        <div>
          <span className="field-label">{t.account.language}</span>
          <SegmentedTabs
            mode="choice"
            ariaLabel={t.account.language}
            value={lang}
            onChange={(l) => void savePreferences({ language: l })}
            items={[
              { id: 'de', label: 'Deutsch', icon: <Globe className="w-4 h-4" /> },
              { id: 'en', label: 'English', icon: <Globe className="w-4 h-4" /> },
            ]}
          />
        </div>
        <div>
          <span className="field-label">{t.account.theme}</span>
          <SegmentedTabs
            mode="choice"
            ariaLabel={t.account.theme}
            value={theme}
            onChange={(th) => void savePreferences({ theme: th })}
            items={[
              { id: 'light', label: t.account.themeLight, icon: <Sun className="w-4 h-4" /> },
              { id: 'dark', label: t.account.themeDark, icon: <Moon className="w-4 h-4" /> },
            ]}
          />
        </div>
        <p className="muted text-xs">{t.account.lookNote}</p>
      </div>
      <div className="border-t border-[var(--c-border)] pt-4 mt-4" data-hint="acct-helper">
        <h3 className="font-semibold">{t.account.helperTitle}</h3>
        <p className="muted text-[13px] mt-0.5 mb-3">{t.account.helperText}</p>
        <Button
          variant="outline"
          icon={<KeyRound className="w-4 h-4" />}
          onClick={() => {
            resetHelper();
            notify.ok(t.account.helperDone);
          }}
        >
          {t.account.helperRestart}
        </Button>
      </div>
    </SettingsCard>
  );
}

export function Account() {
  const { t } = useLang();
  const { user } = useAuth();
  const notify = useNotices();
  const route = useRoute();
  const section = route.accountSection ?? 'password';
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      setInfo(await accountApi.get());
      setFailed(false);
    } catch (err) {
      setFailed(true);
      notify.error(t.account.loadFailed, err);
    }
  }, [notify, t]);

  // The account data is loaded whenever a section that needs it opens, so an earlier failure heals by itself.
  const needsInfo = section === '2fa';
  useEffect(() => {
    if (needsInfo) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsInfo]);

  if (!user) return null;
  const tabs: { id: AccountSection; label: string }[] = [
    { id: 'password', label: t.account.tabs.password },
    { id: '2fa', label: t.account.tabs['2fa'] },
    { id: 'look', label: t.account.tabs.look },
  ];

  return (
    <div>
      <PageHeader title={t.account.title} subtitle={fill(t.account.subtitle, { name: user.userName, role: t.account.roles[user.role] })} />
      <SegmentedTabs className="mb-5" data-hint="acct-tabs" ariaLabel={t.account.tabsLabel} value={section} onChange={goToAccount} items={tabs} />
      {section === 'password' && <PasswordCard />}
      {section === '2fa' &&
        (info ? (
          <TwoFactorCard info={info} reload={reload} />
        ) : failed ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[var(--c-danger-text)] font-medium">{t.account.loadFailed}</p>
            <Button variant="outline" size="sm" onClick={() => void reload()}>
              {t.common.retry}
            </Button>
          </div>
        ) : (
          <p className="muted">{t.common.loading}</p>
        ))}
      {section === 'look' && <LookCard />}
    </div>
  );
}
