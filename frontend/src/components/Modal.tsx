import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useDialogLock } from '../lib/dialogLock';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useLang } from '../hooks/usePrefs';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** id of the element that names the dialog. */
  labelledBy: string;
  describedBy?: string;
  role?: 'dialog' | 'alertdialog';
  /** Corner close button in a notch (windows). Off for confirmation dialogs, which have their own buttons. */
  notch?: boolean;
  /** Element that receives focus on open (destructive confirms focus "Cancel"). */
  initialFocus?: RefObject<HTMLElement | null>;
  className?: string;
  centered?: boolean;
  /** When true, Escape and a click on the backdrop are ignored; only the buttons in the dialog close it (unrepeatable content). */
  lockDismiss?: boolean;
  children: ReactNode;
}

/** The one dialog shell: own overlay, focus trap, Esc and backdrop close, reduced motion respected. */
export function Modal(props: ModalProps) {
  return createPortal(<AnimatePresence>{props.open && <ModalBody key="modal" {...props} />}</AnimatePresence>, document.body);
}

function ModalBody({ onClose, labelledBy, describedBy, role = 'dialog', notch = true, initialFocus, className, centered, lockDismiss, children }: ModalProps) {
  const { t } = useLang();
  const ref = useRef<HTMLDivElement>(null);
  useDialogLock(true);
  useFocusTrap(ref, true, initialFocus);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (!lockDismiss) onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, lockDismiss]);

  return (
    <motion.div
      className={`scrim ${centered ? 'center' : ''}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !lockDismiss) onClose();
      }}
    >
      <motion.div
        ref={ref}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        className={`dlg ${className ?? ''}`}
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
      >
        {notch && (
          <div className="notch">
            <button type="button" aria-label={t.common.close} onClick={onClose}>
              <X className="w-5 h-5" />
            </button>
          </div>
        )}
        {children}
      </motion.div>
    </motion.div>
  );
}
