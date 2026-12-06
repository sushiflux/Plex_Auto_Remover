import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useDialogLock } from '../lib/dialogLock';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useLang } from '../hooks/usePrefs';

/** Navigation drawer for narrow screens: the same sidebar tree, laid over the content. */
export function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return createPortal(<AnimatePresence>{open && <DrawerBody key="drawer" onClose={onClose}>{children}</DrawerBody>}</AnimatePresence>, document.body);
}

function DrawerBody({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const { t } = useLang();
  const ref = useRef<HTMLDivElement>(null);
  useDialogLock(true);
  useFocusTrap(ref, true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <motion.div
      className="fixed inset-0 z-[60]"
      style={{ background: 'var(--c-scrim)' }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={t.nav.main}
        className="h-full w-[280px] max-w-[85vw] [&_.side]:w-full"
        style={{ background: 'var(--c-surface)', boxShadow: 'var(--shadow-pop)' }}
        initial={{ x: -300 }}
        animate={{ x: 0 }}
        exit={{ x: -300 }}
        transition={{ type: 'spring', stiffness: 380, damping: 38 }}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}
