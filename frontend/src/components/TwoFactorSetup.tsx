import { useState } from 'react';
import { Download, ShieldAlert, ShieldCheck } from 'lucide-react';
import { accountApi } from '../api/auth';
import { ApiError } from '../api/client';
import { Button } from './Button';
import { CopyButton } from './CopyButton';
import { Field } from './Field';
import { QrCode } from './QrCode';
import { useNotices } from '../hooks/useNotices';
import { useLang } from '../hooks/usePrefs';
import { TOTP_LENGTH, digitsRule, required } from '../lib/authRules';
import type { TwoFactorSetupData } from '../types';

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="stepno">{n}</span>
      <div className="flex-1 min-w-0">
        <h3 className="font-semibold mt-0.5 mb-2">{title}</h3>
        {children}
      </div>
    </div>
  );
}

/** Recovery codes, shown once: copy, download and a clear warning. */
export function RecoveryCodes({ codes, title }: { codes: string[]; title: string }) {
  const { t } = useLang();
  const text = [title, '', ...codes, '', new Date().toISOString()].join('\n');
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = t.account.codesFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };
  return (
    <div>
      <div className="codes" data-testid="recovery-codes">
        {codes.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 mt-2.5">
        <CopyButton outline label={t.account.copyCodes} getText={() => codes.join('\n')} />
        <Button variant="outline" size="sm" icon={<Download className="w-3.5 h-3.5" />} onClick={download}>
          {t.account.downloadCodes}
        </Button>
      </div>
      <div className="warn-box mt-3">
        <ShieldAlert className="w-4 h-4" aria-hidden="true" />
        <span>{t.account.codesWarn}</span>
      </div>
    </div>
  );
}

/**
 * Two-factor setup in three steps: scan the QR code (or type the key), confirm a code, save the recovery codes.
 * `onFinished` runs after the user confirmed they saved the codes.
 */
export function TwoFactorSetup({ onFinished }: { onFinished: () => void }) {
  const { t } = useLang();
  const notify = useNotices();
  const [data, setData] = useState<TwoFactorSetupData | null>(null);
  const [starting, setStarting] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);

  const start = async () => {
    setStarting(true);
    try {
      setData(await accountApi.twoFactorSetup());
    } catch (err) {
      notify.error(t.account.tfaSetupFailed, err);
    } finally {
      setStarting(false);
    }
  };

  const complete = code.length === TOTP_LENGTH && /^\d+$/.test(code);
  const confirm = async () => {
    if (!complete) return;
    setConfirming(true);
    try {
      setCodes((await accountApi.twoFactorConfirm(code)).recoveryCodes);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_two_factor_code') setCodeError(t.account.badCode);
      else notify.error(t.account.tfaConfirmFailed, err);
    } finally {
      setConfirming(false);
    }
  };

  if (!data) {
    return (
      <div>
        <p className="muted mb-4">{t.account.tfaIntro}</p>
        <Button variant="primary" loading={starting} onClick={() => void start()} icon={<ShieldCheck className="w-4 h-4" />}>
          {t.account.tfaStart}
        </Button>
      </div>
    );
  }

  const spaced = data.secret.replace(/(.{4})/g, '$1 ').trim();
  return (
    <div className="space-y-6" data-testid="tfa-setup">
      <Step n={1} title={t.account.step1}>
        <div className="flex flex-wrap items-start gap-4">
          <QrCode value={data.otpauthUri} label={t.account.qrAlt} />
          <div className="flex-1 min-w-[180px]">
            <p className="muted text-xs mb-2">{t.account.step1Text}</p>
            <div className="pathbox !mb-2">
              <code className="mono text-[var(--c-text)] break-all" data-testid="tfa-secret">
                {spaced}
              </code>
            </div>
            <CopyButton outline label={t.account.copySecret} getText={() => data.secret} />
          </div>
        </div>
      </Step>

      <Step n={2} title={t.account.step2}>
        <Field
          className="max-w-[260px]"
          label={t.account.codeLabel}
          inputMode="numeric"
          codeStyle
          maxLength={TOTP_LENGTH}
          autoComplete="one-time-code"
          value={code}
          disabled={codes !== null}
          onChange={(v) => {
            setCode(v);
            setCodeError('');
          }}
          // A half-entered code is unfinished, not wrong: only a wrong character is red.
          rule={required(t, digitsRule(t))}
          serverError={codeError}
          help={code !== '' && code.length < TOTP_LENGTH && !/\D/.test(code) ? `${code.length} / ${TOTP_LENGTH}` : undefined}
          onEnter={() => void confirm()}
        />
        {!codes && (
          <Button variant="primary" loading={confirming} aria-disabled={!complete || undefined} onClick={() => void confirm()}>
            {t.account.tfaActivate}
          </Button>
        )}
      </Step>

      {codes && (
        <Step n={3} title={t.account.step3}>
          <RecoveryCodes codes={codes} title={t.account.step3} />
          <div className="mt-4">
            <Button variant="primary" onClick={onFinished}>
              {t.account.codesDone}
            </Button>
          </div>
        </Step>
      )}
    </div>
  );
}
