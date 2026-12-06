import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Modal } from './Modal';
import { Button } from './Button';

interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

/**
 * Promise-based confirmation in our own dialog (never window.confirm). The action is named on the button,
 * destructive confirmations use the destructive tone and start with focus on "Cancel".
 */
export function useConfirm() {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // Keep the last texts while the dialog fades out.
  const lastRef = useRef<PendingConfirm | null>(null);
  if (pending) lastRef.current = pending;
  const shown = pending ?? lastRef.current;

  const confirm = useCallback(
    (options: ConfirmOptions): Promise<boolean> =>
      new Promise((resolve) => {
        setPending({ ...options, resolve });
      }),
    [],
  );

  const close = (value: boolean) => {
    pending?.resolve(value);
    setPending(null);
  };

  const dialog: ReactNode = shown ? (
    <Modal
      open={pending !== null}
      onClose={() => close(false)}
      role="alertdialog"
      labelledBy="confirm-title"
      describedBy="confirm-desc"
      notch={false}
      centered
      initialFocus={shown.destructive ? cancelRef : confirmRef}
    >
      <h2 id="confirm-title" className="text-lg font-semibold">
        {shown.title}
      </h2>
      <p id="confirm-desc" className="mt-2 text-sm leading-relaxed text-[var(--c-text-muted)] whitespace-pre-wrap">
        {shown.message}
      </p>
      <div className="flex justify-end gap-2 pt-5">
        <Button ref={cancelRef} variant="outline" onClick={() => close(false)}>
          {shown.cancelLabel}
        </Button>
        <Button ref={confirmRef} variant={shown.destructive ? 'danger-fill' : 'primary'} onClick={() => close(true)}>
          {shown.confirmLabel}
        </Button>
      </div>
    </Modal>
  ) : null;

  return { confirm, dialog };
}
