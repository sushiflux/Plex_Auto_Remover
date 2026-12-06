import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, KeyRound, Lock, Plus, ShieldCheck, ShieldOff, Trash2, UserCheck, UserX } from 'lucide-react';
import { adminApi } from '../../api/auth';
import { ApiError } from '../../api/client';
import { Button } from '../../components/Button';
import { Field, SubmitAttemptContext } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { PasswordFields, passwordPairValid } from '../../components/PasswordFields';
import { Scroll } from '../../components/Scroll';
import { SegmentedTabs } from '../../components/SegmentedTabs';
import { SettingsCard } from '../../components/SettingsCard';
import { Tip } from '../../components/Tip';
import { Toggle } from '../../components/Toggle';
import { useApp } from '../../hooks/AppContext';
import { useAuth } from '../../hooks/AuthContext';
import { useNotices } from '../../hooks/useNotices';
import { useLang } from '../../hooks/usePrefs';
import { userNameRule } from '../../lib/authRules';
import { fill, formatDate } from '../../lib/format';
import { closeDialog, openDialog, useDialogParam } from '../../lib/router';
import type { AdminUser, Role } from '../../types';

const COLS = 'md:grid-cols-[minmax(170px,1.5fr)_52px_64px_110px_minmax(120px,1fr)_176px]';

// ---------- dialogs ----------

function CreateUserDialog({ onCreated }: { onCreated: () => void }) {
  const { t } = useLang();
  const { status } = useAuth();
  const notify = useNotices();
  const [userName, setUserName] = useState('');
  const [nameError, setNameError] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [pwError, setPwError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!status) return null;
  const nameRule = userNameRule(status.userNameRules, t);

  const create = async () => {
    if (nameRule(userName) !== '' || !passwordPairValid(status.passwordRules, t, userName, password, repeat)) {
      setSubmitted(true);
      window.setTimeout(() => document.querySelector<HTMLElement>('.dlg [data-invalid] input')?.focus(), 0);
      return;
    }
    setBusy(true);
    try {
      await adminApi.createUser(userName, role, password);
      notify.ok(fill(t.users.createdDone, { name: userName }));
      onCreated();
    } catch (err) {
      if (err instanceof ApiError && (err.field === 'userName' || err.code === 'user_name_taken' || err.code === 'invalid_user_name' || err.code === 'user_name_reserved')) setNameError(err.displayMessage);
      else if (err instanceof ApiError && (err.field === 'initialPassword' || err.code.startsWith('password_'))) setPwError(err.displayMessage);
      else notify.error(t.users.createFailed, err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={closeDialog} labelledBy="cu-title" className="!w-[min(520px,100%)]">
      <h2 id="cu-title" className="text-lg font-semibold pr-12">
        {t.users.createTitle}
      </h2>
      <p className="muted mt-1 mb-3 text-sm">{t.users.createText}</p>
      <Scroll className="min-h-0 flex-1">
        <SubmitAttemptContext.Provider value={submitted}>
          <div className="px-0.5">
            <Field
              label={t.auth.userName}
              autoComplete="off"
              value={userName}
              onChange={(v) => {
                setUserName(v);
                setNameError('');
              }}
              rule={nameRule}
              serverError={nameError}
            />
            <PasswordFields
              rules={status.passwordRules}
              userName={userName}
              newLabel={t.users.initialPassword}
              repeatLabel={t.users.repeatInitialPassword}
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
            <span className="field-label">{t.users.role}</span>
            <SegmentedTabs
              mode="choice"
              ariaLabel={t.users.role}
              value={role}
              onChange={setRole}
              items={[
                { id: 'viewer', label: t.users.roleViewer },
                { id: 'admin', label: t.users.roleAdmin },
              ]}
            />
          </div>
        </SubmitAttemptContext.Provider>
      </Scroll>
      <div className="flex justify-end gap-2 pt-4">
        <Button variant="outline" onClick={closeDialog}>
          {t.users.cancel}
        </Button>
        <Button variant="primary" loading={busy} icon={<Plus className="w-4 h-4" />} onClick={() => void create()}>
          {t.users.createAction}
        </Button>
      </div>
    </Modal>
  );
}

function ResetPasswordDialog({ user, onDone }: { user: AdminUser; onDone: () => void }) {
  const { t } = useLang();
  const { status } = useAuth();
  const notify = useNotices();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [pwError, setPwError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!status) return null;

  const run = async () => {
    if (!passwordPairValid(status.passwordRules, t, user.userName, password, repeat)) {
      setSubmitted(true);
      return;
    }
    setBusy(true);
    try {
      await adminApi.resetPassword(user.id, password);
      notify.ok(fill(t.users.resetPwDone, { name: user.userName }));
      onDone();
    } catch (err) {
      if (err instanceof ApiError && (err.field === 'newPassword' || err.code.startsWith('password_'))) setPwError(err.displayMessage);
      else notify.error(t.users.resetPwFailed, err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={closeDialog} role="alertdialog" labelledBy="rp-title" describedBy="rp-desc" className="!w-[min(520px,100%)]">
      <h2 id="rp-title" className="text-lg font-semibold pr-12">
        {fill(t.users.resetPwTitle, { name: user.userName })}
      </h2>
      <p id="rp-desc" className="muted mt-1 mb-3 text-sm">
        {fill(t.users.resetPwText, { name: user.userName })}
      </p>
      <Scroll className="min-h-0 flex-1">
        <SubmitAttemptContext.Provider value={submitted}>
          <div className="px-0.5">
            <PasswordFields
              rules={status.passwordRules}
              userName={user.userName}
              newLabel={t.users.newPassword}
              repeatLabel={t.account.repeatPassword}
              value={password}
              onChange={(v) => {
                setPassword(v);
                setPwError('');
              }}
              repeat={repeat}
              onRepeat={setRepeat}
              serverError={pwError}
              onEnter={() => void run()}
            />
          </div>
        </SubmitAttemptContext.Provider>
      </Scroll>
      <div className="flex justify-end gap-2 pt-4">
        <Button variant="outline" onClick={closeDialog}>
          {t.users.cancel}
        </Button>
        <Button variant="danger-fill" loading={busy} onClick={() => void run()}>
          {t.users.resetPwAction}
        </Button>
      </div>
    </Modal>
  );
}

type ConfirmKind = 'reset2fa' | 'disable' | 'delete';

function ConfirmUserDialog({ kind, user, onDone }: { kind: ConfirmKind; user: AdminUser; onDone: () => void }) {
  const { t } = useLang();
  const notify = useNotices();
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const texts = {
    reset2fa: { title: t.users.reset2faTitle, text: t.users.reset2faText, action: t.users.reset2faAction, done: t.users.reset2faDone, fail: t.users.reset2faFailed },
    disable: { title: t.users.disableTitle, text: t.users.disableText, action: t.users.disableAction, done: t.users.disableDone, fail: t.users.toggleFailed },
    delete: { title: t.users.deleteTitle, text: t.users.deleteText, action: t.users.deleteAction, done: t.users.deleteDone, fail: t.users.deleteFailed },
  }[kind];

  const run = async () => {
    setBusy(true);
    try {
      if (kind === 'reset2fa') await adminApi.reset2fa(user.id);
      else if (kind === 'disable') await adminApi.updateUser(user.id, { disabled: true });
      else await adminApi.deleteUser(user.id);
      notify.ok(fill(texts.done, { name: user.userName }));
      onDone();
    } catch (err) {
      notify.error(fill(texts.fail, { name: user.userName }), err);
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={closeDialog} role="alertdialog" labelledBy="cf-title" describedBy="cf-desc" className="!w-[min(480px,100%)]" initialFocus={cancelRef}>
      <h2 id="cf-title" className="text-lg font-semibold pr-12">
        {fill(texts.title, { name: user.userName })}
      </h2>
      <p id="cf-desc" className="mt-2 text-sm muted">
        {fill(texts.text, { name: user.userName })}
      </p>
      <div className="flex justify-end gap-2 pt-5">
        <Button ref={cancelRef} variant="outline" onClick={closeDialog}>
          {t.users.cancel}
        </Button>
        <Button variant="danger-fill" loading={busy} onClick={() => void run()}>
          {texts.action}
        </Button>
      </div>
    </Modal>
  );
}

// ---------- the page ----------

export function Users() {
  const { t, lang } = useLang();
  const { user: me } = useAuth();
  const { confirm } = useApp();
  const notify = useNotices();
  const { dialog, uid } = useDialogParam();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [enforce, setEnforce] = useState<boolean | null>(null);
  const [pending, setPending] = useState<Set<number>>(new Set());
  const [enforcing, setEnforcing] = useState(false);

  const load = useCallback(async () => {
    try {
      setUsers(await adminApi.users());
    } catch (err) {
      notify.error(t.users.loadFailed, err);
    }
  }, [notify, t]);

  useEffect(() => {
    void load();
    adminApi.security().then((s) => setEnforce(s.enforce2Fa)).catch((err) => notify.error(t.users.enforceFailed, err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const list = users ?? [];
  const activeAdmins = list.filter((u) => u.role === 'admin' && !u.disabled).length;
  const isLastAdmin = (u: AdminUser) => u.role === 'admin' && !u.disabled && activeAdmins <= 1;

  const mark = async (id: number, fn: () => Promise<void>) => {
    setPending((s) => new Set(s).add(id));
    try {
      await fn();
    } finally {
      setPending((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  };

  const setRole = (u: AdminUser, role: Role) =>
    mark(u.id, async () => {
      try {
        const updated = await adminApi.updateUser(u.id, { role });
        setUsers((cur) => cur?.map((x) => (x.id === updated.id ? updated : x)) ?? cur);
      } catch (err) {
        notify.error(fill(t.users.roleFailed, { name: u.userName }), err);
        void load();
      }
    });

  const enable = (u: AdminUser) =>
    mark(u.id, async () => {
      try {
        const updated = await adminApi.updateUser(u.id, { disabled: false });
        setUsers((cur) => cur?.map((x) => (x.id === updated.id ? updated : x)) ?? cur);
        notify.ok(fill(t.users.enableDone, { name: u.userName }));
      } catch (err) {
        notify.error(fill(t.users.toggleFailed, { name: u.userName }), err);
      }
    });

  const toggleEnforce = async (on: boolean) => {
    if (on) {
      const ok = await confirm({
        title: t.users.enforceConfirmTitle,
        message: t.users.enforceConfirmText,
        confirmLabel: t.users.enforceConfirmAction,
        cancelLabel: t.users.cancel,
        destructive: false,
      });
      if (!ok) return;
    }
    setEnforcing(true);
    try {
      const res = await adminApi.setSecurity(on);
      setEnforce(res.enforce2Fa);
      notify.ok(res.enforce2Fa ? fill(t.users.enforceOnDone, { n: res.affectedUsers }) : t.users.enforceOffDone);
      void load();
    } catch (err) {
      notify.error(t.users.enforceFailed, err);
    } finally {
      setEnforcing(false);
    }
  };

  const target = uid ? list.find((u) => u.id === uid) : undefined;
  const afterDialog = () => {
    closeDialog();
    void load();
  };

  const lockedUntil = (u: AdminUser) => (u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now() ? u.lockedUntil : null);

  const roleCell = (u: AdminUser, role: Role) => {
    const on = u.role === role;
    const self = u.id === me?.id;
    const roleName = role === 'admin' ? t.users.colAdmin : t.users.colViewer;
    let reason = '';
    if (self) reason = t.users.lockSelfRole;
    else if (role === 'viewer' && isLastAdmin(u)) reason = t.users.lockLastAdmin;
    const locked = reason !== '';
    const label = fill(t.users.roleCell, { name: u.userName, role: roleName });
    const cell = (
      <button
        type="button"
        className="mx-hit"
        role="radio"
        aria-checked={on}
        aria-label={label}
        aria-disabled={locked || pending.has(u.id) || on || undefined}
        onClick={() => {
          if (!locked && !on && !pending.has(u.id)) void setRole(u, role);
        }}
      >
        <span className={`mx ${on ? 'on' : ''} ${locked ? 'lock' : ''}`}>{on ? <Check className="w-3.5 h-3.5" /> : locked ? <Lock className="w-3.5 h-3.5" /> : null}</span>
      </button>
    );
    return locked ? (
      <Tip label={reason} asName={false} side="top">
        {cell}
      </Tip>
    ) : (
      cell
    );
  };

  const actionBtn = (key: string, label: string, icon: ReactNode, onClick: () => void, lock = '', danger = false) => {
    const btn = (
      <button
        type="button"
        className="icon-btn sm"
        aria-label={label}
        aria-disabled={lock !== '' || undefined}
        style={{ ...(lock ? { opacity: 0.45, cursor: 'not-allowed' } : {}), ...(danger && !lock ? { color: 'var(--c-danger-text)' } : {}) }}
        onClick={() => lock === '' && onClick()}
        data-testid={key}
      >
        {icon}
      </button>
    );
    return <Tip label={lock || label} asName={false} side="top">{btn}</Tip>;
  };

  return (
    <div>
      <SettingsCard className="mb-4 !py-4">
        <div className="flex items-center justify-between gap-4" data-hint="usr-enforce">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{t.users.enforceTitle}</h2>
            <p className="muted text-[13px] mt-0.5">{t.users.enforceText}</p>
          </div>
          <Toggle checked={enforce === true} disabled={enforce === null || enforcing} onChange={(v) => void toggleEnforce(v)} label={t.users.enforceTitle} />
        </div>
      </SettingsCard>

      <section className="card !p-0" data-hint="usr-matrix" data-testid="users-matrix">
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{t.users.title}</h2>
            <p className="muted text-[13px]">{t.users.intro}</p>
          </div>
          <Button variant="primary" data-hint="usr-create" icon={<Plus className="w-4 h-4" />} onClick={() => openDialog('create')}>
            {t.users.create}
          </Button>
        </div>
        <div className={`hidden md:grid ${COLS} gap-x-2 px-4 py-2.5 border-y border-[var(--c-border)] text-xs font-semibold muted items-center`}>
          <span>{t.users.colUser}</span>
          <span className="text-center">{t.users.colAdmin}</span>
          <span className="text-center">{t.users.colViewer}</span>
          <span>{t.users.colTfa}</span>
          <span>{t.users.colLast}</span>
          <span className="text-right">{t.users.colActions}</span>
        </div>
        {users === null && <p className="muted p-6 text-center">{t.common.loading}</p>}
        {list.map((u) => {
          const self = u.id === me?.id;
          const lastAdmin = isLastAdmin(u);
          const locked = lockedUntil(u);
          return (
            <div key={u.id} className={`grid grid-cols-1 ${COLS} gap-x-2 gap-y-1 items-center px-4 py-2 border-b border-[var(--c-border)] last:border-b-0 md:min-h-[60px]`} data-testid={`user-row-${u.userName}`}>
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={`avatar ${u.role === 'admin' ? '' : 'alt'}`} aria-hidden="true">
                  {u.userName.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <b className="font-semibold break-words">
                    {u.userName}
                    {self && <span className="chip n !h-5 ml-1.5">{t.users.you}</span>}
                  </b>
                  <div className="flex flex-wrap gap-1 empty:hidden">
                    {u.disabled && <span className="chip err !h-5">{t.users.statusDisabled}</span>}
                    {locked && <span className="chip err !h-5">{fill(t.users.statusLocked, { time: formatDate(locked, lang, '') })}</span>}
                    {u.mustChangePassword && <span className="chip pin !h-5">{t.users.statusMustChange}</span>}
                    {u.mustSetup2Fa && <span className="chip pin !h-5">{t.users.statusMustSetup}</span>}
                  </div>
                </div>
              </div>
              <div className="flex items-center md:justify-center gap-2" role="radiogroup" aria-label={u.userName}>
                <span className="md:hidden text-xs muted w-16">{t.users.colAdmin}</span>
                {roleCell(u, 'admin')}
              </div>
              <div className="flex items-center md:justify-center gap-2">
                <span className="md:hidden text-xs muted w-16">{t.users.colViewer}</span>
                {roleCell(u, 'viewer')}
              </div>
              <div>
                {u.twoFactorEnabled ? (
                  <span className="chip ok">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {t.users.tfaOn}
                  </span>
                ) : (
                  <span className="chip n">{t.users.tfaOff}</span>
                )}
              </div>
              <div className="text-[13px] muted">{u.lastLoginAt ? formatDate(u.lastLoginAt, lang, '') : t.users.never}</div>
              <div className="flex md:justify-end items-center">
                {actionBtn(`pw-${u.userName}`, fill(t.users.actResetPassword, { name: u.userName }), <KeyRound className="w-4 h-4" />, () => openDialog('resetpw', u.id), self ? t.users.lockSelfResetPw : '')}
                {actionBtn(`2fa-${u.userName}`, fill(t.users.actReset2fa, { name: u.userName }), <ShieldOff className="w-4 h-4" />, () => openDialog('reset2fa', u.id), self ? t.users.lockSelfReset2fa : u.twoFactorEnabled ? '' : t.users.no2fa)}
                {u.disabled
                  ? actionBtn(`enable-${u.userName}`, fill(t.users.actEnable, { name: u.userName }), <UserCheck className="w-4 h-4" />, () => void enable(u))
                  : actionBtn(`disable-${u.userName}`, fill(t.users.actDisable, { name: u.userName }), <UserX className="w-4 h-4" />, () => openDialog('disable', u.id), self ? t.users.lockSelfDisable : lastAdmin ? t.users.lockLastAdminDisable : '')}
                {actionBtn(`delete-${u.userName}`, fill(t.users.actDelete, { name: u.userName }), <Trash2 className="w-4 h-4" />, () => openDialog('delete', u.id), self ? t.users.lockSelfDelete : lastAdmin ? t.users.lockLastAdminDelete : '', true)}
              </div>
            </div>
          );
        })}
      </section>

      {dialog === 'create' && <CreateUserDialog onCreated={afterDialog} />}
      {dialog === 'resetpw' && target && <ResetPasswordDialog user={target} onDone={afterDialog} />}
      {(dialog === 'reset2fa' || dialog === 'disable' || dialog === 'delete') && target && <ConfirmUserDialog kind={dialog} user={target} onDone={afterDialog} />}
    </div>
  );
}
