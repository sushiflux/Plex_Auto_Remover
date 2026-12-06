import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, Bell, FlaskConical, FolderOpen, KeyRound, LogOut, Moon, SearchCheck, ShieldCheck, Sun, Users } from 'lucide-react';
import { api } from '../../api/endpoints';
import { accountApi } from '../../api/auth';
import { ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import { Field, SubmitAttemptContext } from '../../components/Field';
import { Logo } from '../../components/Logo';
import { PasswordFields, passwordPairValid } from '../../components/PasswordFields';
import { SegmentedTabs } from '../../components/SegmentedTabs';
import { Tip } from '../../components/Tip';
import { TwoFactorSetup } from '../../components/TwoFactorSetup';
import { useAuth } from '../../hooks/AuthContext';
import { useNotices } from '../../hooks/useNotices';
import { useLang } from '../../hooks/usePrefs';
import { RECOVERY_CODE_LENGTH, SETUP_CODE_LENGTH, TOTP_LENGTH, codeCharsRule, digitsRule, required, stripDashes, userNameRule } from '../../lib/authRules';
import { fill } from '../../lib/format';
import { getBuildInfo, setBuildInfo } from '../../lib/buildInfo';
import type { AppMeta, AuthStatus } from '../../types';

const FEATURE_ICONS = [SearchCheck, Users, ShieldCheck, FlaskConical, Bell];

function BrandPanel() {
  const { t } = useLang();
  const rings = [300, 250, 200, 150, 100];
  return (
    <section className="brand" aria-label={t.auth.brandLabel}>
      <svg className="art" viewBox="0 0 640 640" fill="none" stroke="#fbbf24" strokeOpacity=".22" strokeWidth="1.5" aria-hidden="true">
        {rings.map((r, i) => (
          <circle key={r} cx="320" cy="320" r={r} strokeDasharray={i % 2 ? '3 9' : undefined} />
        ))}
        <path d="M320 20v600M20 320h600" strokeOpacity=".12" />
      </svg>
      <svg className="art-2" viewBox="0 0 340 340" fill="none" stroke="#fbbf24" strokeOpacity=".25" strokeWidth="1.5" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => {
          const h = 30 + ((i * 37) % 120);
          return <rect key={i} x={20 + i * 34} y={240 - h} width="18" height={h} />;
        })}
      </svg>
      <div className="bhead">
        <Logo size={56} />
        <span className="wm">Plex Auto Remover</span>
      </div>
      <h2 className="tag-l">{t.auth.headline}</h2>
      <p className="tag-s">{t.auth.tagline}</p>
      <div className="feats">
        {t.auth.features.map((f, i) => {
          const Icon = FEATURE_ICONS[i] ?? SearchCheck;
          return (
            <div className="feat" key={f.title}>
              <span className="fi">
                <Icon className="w-5 h-5" />
              </span>
              <div>
                <b>{f.title}</b>
                <span className="t">{f.text}</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Sign-in layout, variant A: 1/3 form, 2/3 dark brand panel, version with channel symbol below, no credit line. */
function AuthLayout({ children }: { children: ReactNode }) {
  const { t, lang, theme } = useLang();
  const { savePreferences } = useAuth();
  const [meta, setMeta] = useState<AppMeta | null>(getBuildInfo());
  useEffect(() => {
    if (meta) return;
    api.meta().then((m) => {
      setBuildInfo(m);
      setMeta(m);
    }).catch(() => undefined);
  }, [meta]);

  return (
    <div className="auth" data-testid="auth-screen">
      <div className="auth-form">
        <div className="auth-top">
          <SegmentedTabs
            mode="choice"
            ariaLabel={t.common.language}
            value={lang}
            onChange={(l) => void savePreferences({ language: l })}
            items={[
              { id: 'de', label: 'DE' },
              { id: 'en', label: 'EN' },
            ]}
          />
          <Tip label={theme === 'dark' ? t.common.themeLight : t.common.themeDark} side="bottom">
            <button type="button" className="icon-btn sm" onClick={() => void savePreferences({ theme: theme === 'dark' ? 'light' : 'dark' })}>
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>
          </Tip>
        </div>
        <div className="auth-body">{children}</div>
        <div className="auth-ver mono" data-testid="auth-version">
          {meta ? meta.displayVersion : ''}
        </div>
      </div>
      <BrandPanel />
    </div>
  );
}

/** Marks every problem of a form after a send attempt and moves focus to the first one. */
function useAttempt() {
  const [submitted, setSubmitted] = useState(false);
  const fail = () => {
    setSubmitted(true);
    window.setTimeout(() => document.querySelector<HTMLElement>('.auth-body [data-invalid] input')?.focus(), 0);
  };
  return { submitted, fail };
}

// ---------- sign-in ----------

export function LoginScreen() {
  const { t } = useLang();
  const { login } = useAuth();
  const notify = useNotices();
  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const complete = userName.trim() !== '' && password !== '';

  const submit = async () => {
    if (!complete || busy) return;
    setBusy(true);
    try {
      await login(userName.trim(), password);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_credentials') setError(t.auth.badCredentials);
      else notify.error(t.auth.signInFailed, err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <h1>{t.auth.signIn}</h1>
      <p className="sub">{t.auth.signInSub}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field
          label={t.auth.userName}
          autoComplete="username"
          autoFocus
          value={userName}
          onChange={(v) => {
            setUserName(v);
            setError('');
          }}
          // The sign-in form's name and password have no rules (never tell an attacker which part was wrong).
          serverError={error ? ' ' : undefined}
          inlineMessage={false}
        />
        <div className="h-3" />
        <Field
          label={t.auth.password}
          type="password"
          revealable
          autoComplete="current-password"
          value={password}
          onChange={(v) => {
            setPassword(v);
            setError('');
          }}
          serverError={error}
        />
        <Button type="submit" variant="primary" className="w-full" loading={busy} aria-disabled={!complete || undefined}>
          {t.auth.signIn}
        </Button>
      </form>
    </AuthLayout>
  );
}

// ---------- second factor ----------

export function TwoFactorScreen() {
  const { t } = useLang();
  const { login2fa, logout, refreshStatus, cancelTwoFactor } = useAuth();
  const notify = useNotices();
  const [recovery, setRecovery] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const total = recovery ? RECOVERY_CODE_LENGTH : TOTP_LENGTH;
  const clean = recovery ? stripDashes(value) : value;
  const complete = clean.length === total && (recovery ? /^[A-Za-z0-9]+$/.test(clean) : /^\d+$/.test(clean));

  const submit = async () => {
    if (!complete || busy) return;
    setBusy(true);
    try {
      await login2fa(recovery ? { recoveryCode: value.trim() } : { code: value });
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'invalid_two_factor_code' || err.code === 'invalid_recovery_code')) {
        setError(recovery ? t.auth.badRecovery : t.auth.badCode);
      } else {
        notify.error(t.auth.twoFactorFailed, err);
        if (err instanceof ApiError && err.code === 'two_factor_session_expired') {
          cancelTwoFactor();
          await refreshStatus();
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const switchMode = () => {
    setRecovery((r) => !r);
    setValue('');
    setError('');
  };

  return (
    <AuthLayout>
      <h1>{recovery ? t.auth.recoveryTitle : t.auth.twoFactorTitle}</h1>
      <p className="sub">{recovery ? t.auth.recoverySub : t.auth.twoFactorSub}</p>
      <Field
        key={recovery ? 'recovery' : 'app'}
        label={recovery ? t.auth.recoveryLabel : t.auth.code}
        inputMode={recovery ? 'text' : 'numeric'}
        codeStyle
        autoFocus
        maxLength={recovery ? RECOVERY_CODE_LENGTH + 1 : TOTP_LENGTH}
        autoComplete="one-time-code"
        value={value}
        onChange={(v) => {
          setValue(recovery ? v.toUpperCase() : v);
          setError('');
        }}
        // Half-entered is calm; only a character that can never be part of the code is red.
        rule={required(t, recovery ? codeCharsRule(t) : digitsRule(t))}
        serverError={error}
        help={clean !== '' && !complete ? fill(recovery ? t.auth.charsProgress : t.auth.digitsProgress, { have: clean.length, total }) : undefined}
        onEnter={() => void submit()}
      />
      <div className="space-y-2.5 mt-1">
        <Button variant="primary" className="w-full" loading={busy} aria-disabled={!complete || undefined} onClick={() => void submit()}>
          {t.auth.confirm}
        </Button>
        <button type="button" className="linkbtn" onClick={switchMode}>
          <KeyRound className="w-3.5 h-3.5" />
          {recovery ? t.auth.useApp : t.auth.useRecovery}
        </button>
        <Button variant="outline" className="w-full" icon={<ArrowLeft className="w-4 h-4" />} onClick={() => void logout()}>
          {t.auth.backToLogin}
        </Button>
      </div>
    </AuthLayout>
  );
}

// ---------- first-time setup ----------

export function SetupScreen({ status }: { status: AuthStatus }) {
  const { t } = useLang();
  const { setup } = useAuth();
  const notify = useNotices();
  const [step, setStep] = useState<1 | 2>(1);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [pwError, setPwError] = useState('');
  const [nameError, setNameError] = useState('');
  const [busy, setBusy] = useState(false);
  const attempt = useAttempt();

  const nameRule = userNameRule(status.userNameRules, t);
  const codeClean = stripDashes(code);
  const codeComplete = codeClean.length >= SETUP_CODE_LENGTH && !/[^A-Za-z0-9]/.test(codeClean);

  const create = async () => {
    const valid = nameRule(userName) === '' && passwordPairValid(status.passwordRules, t, userName, password, repeat);
    if (!valid) return attempt.fail();
    setBusy(true);
    try {
      await setup(code.trim(), userName, password);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_setup_code') {
        setCodeError(t.auth.badSetupCode);
        setStep(1);
      } else if (err instanceof ApiError && (err.field === 'userName' || err.code === 'invalid_user_name' || err.code === 'user_name_reserved')) {
        setNameError(err.displayMessage);
      } else if (err instanceof ApiError && (err.field === 'password' || err.code.startsWith('password_'))) {
        setPwError(err.displayMessage);
      } else {
        notify.error(t.auth.setupFailed, err);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <div className="steps" aria-label={fill(t.auth.setupStep, { n: step })}>
        <i className="on" />
        <i className={step === 2 ? 'on' : ''} />
      </div>
      <div className="text-xs muted mb-4">{fill(t.auth.setupStep, { n: step })}</div>
      {step === 1 ? (
        <>
          <h1>{t.auth.setupTitle}</h1>
          <p className="sub">{t.auth.setupCodeSub}</p>
          <div className="pathbox">
            <FolderOpen className="w-4 h-4 shrink-0 mt-px" aria-hidden="true" />
            <span>{t.auth.setupCodeWhere}</span>
          </div>
          <Field
            label={t.auth.setupCodeLabel}
            mono
            autoFocus
            placeholder="XXXX-XXXX-XXXX"
            value={code}
            onChange={(v) => {
              setCode(v.toUpperCase());
              setCodeError('');
            }}
            rule={required(t, codeCharsRule(t))}
            serverError={codeError}
            help={codeClean !== '' && !codeComplete ? fill(t.auth.charsProgress, { have: codeClean.length, total: SETUP_CODE_LENGTH }) : undefined}
            onEnter={() => codeComplete && setStep(2)}
          />
          <Button variant="primary" className="w-full" aria-disabled={!codeComplete || undefined} onClick={() => codeComplete && setStep(2)}>
            {t.auth.next}
          </Button>
        </>
      ) : (
        <SubmitAttemptContext.Provider value={attempt.submitted}>
          <h1>{t.auth.setupAdminTitle}</h1>
          <p className="sub">{t.auth.setupAdminSub}</p>
          <Field
            label={t.auth.userName}
            autoComplete="username"
            autoFocus
            value={userName}
            onChange={(v) => {
              setUserName(v);
              setNameError('');
            }}
            rule={nameRule}
            serverError={nameError}
            onEnter={() => void create()}
          />
          <PasswordFields
            rules={status.passwordRules}
            userName={userName}
            newLabel={t.auth.password}
            repeatLabel={t.account.repeatPassword}
            value={password}
            onChange={(v) => {
              setPassword(v);
              setPwError('');
            }}
            repeat={repeat}
            onRepeat={setRepeat}
            serverError={pwError}
            onEnter={() => void create()}
          />
          <div className="space-y-2.5">
            <Button variant="primary" className="w-full" loading={busy} onClick={() => void create()}>
              {t.auth.createAccount}
            </Button>
            <Button variant="outline" className="w-full" icon={<ArrowLeft className="w-4 h-4" />} onClick={() => setStep(1)}>
              {t.helper.back}
            </Button>
          </div>
        </SubmitAttemptContext.Provider>
      )}
    </AuthLayout>
  );
}

// ---------- obligations before anything else ----------

export function ForcedPasswordScreen({ status }: { status: AuthStatus }) {
  const { t } = useLang();
  const { setStatus, logout } = useAuth();
  const notify = useNotices();
  const [current, setCurrent] = useState('');
  const [currentError, setCurrentError] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [pwError, setPwError] = useState('');
  const [busy, setBusy] = useState(false);
  const attempt = useAttempt();
  const userName = status.user?.userName ?? '';

  const change = async () => {
    if (current === '' || !passwordPairValid(status.passwordRules, t, userName, password, repeat)) return attempt.fail();
    setBusy(true);
    try {
      setStatus(await accountApi.changePassword(current, password));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_current_password') setCurrentError(t.account.badCurrent);
      else if (err instanceof ApiError && (err.field === 'newPassword' || err.code.startsWith('password_'))) setPwError(err.displayMessage);
      else notify.error(t.account.passwordFailed, err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout>
      <SubmitAttemptContext.Provider value={attempt.submitted}>
        <h1>{t.auth.mustChangeTitle}</h1>
        <p className="sub">{t.auth.mustChangeSub}</p>
        <PasswordFields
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
        <div className="space-y-2.5">
          <Button variant="primary" className="w-full" loading={busy} onClick={() => void change()}>
            {t.account.changePassword}
          </Button>
          <Button variant="outline" className="w-full" icon={<LogOut className="w-4 h-4" />} onClick={() => void logout()}>
            {t.auth.signOut}
          </Button>
        </div>
      </SubmitAttemptContext.Provider>
    </AuthLayout>
  );
}

export function ForcedTwoFactorScreen() {
  const { t } = useLang();
  const { refreshStatus, logout } = useAuth();
  return (
    <AuthLayout>
      <h1>{t.auth.mustSetup2faTitle}</h1>
      <p className="sub">{t.auth.mustSetup2faSub}</p>
      <TwoFactorSetup onFinished={() => void refreshStatus()} />
      <div className="mt-5">
        <Button variant="outline" className="w-full" icon={<LogOut className="w-4 h-4" />} onClick={() => void logout()}>
          {t.auth.signOut}
        </Button>
      </div>
    </AuthLayout>
  );
}
