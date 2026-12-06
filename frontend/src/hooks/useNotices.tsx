import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ApiError } from '../api/client';
import { Button } from '../components/Button';
import { ErrorBanner } from '../components/ErrorBanner';
import { Notice } from '../components/Notice';
import { toErrorReport, type ErrorReport } from '../lib/errors';

type Entry =
  | { id: number; kind: 'error'; report: ErrorReport; defaultOpen: boolean; action?: NoticeAction }
  | { id: number; kind: 'ok'; headline: string }
  | { id: number; kind: 'warn'; headline: string; body?: ReactNode; copyText: string; defaultOpen?: boolean };

/** A button under an error headline; pressing it dismisses the notice and runs the action. */
export interface NoticeAction {
  label: string;
  onClick: () => void;
}

interface NoticesApi {
  /** Reports a failed user action with headline (what failed), code, full message and details. */
  error: (headline: string, err: unknown, action?: NoticeAction) => void;
  /** A short success message; disappears by itself. */
  ok: (message: string) => void;
  /** A persistent notice with unfoldable details (scan warnings, skipped items). */
  warn: (headline: string, copyText: string, body?: ReactNode, defaultOpen?: boolean) => void;
  clear: () => void;
}

const NoticesContext = createContext<NoticesApi | null>(null);

const MAX_VISIBLE = 3;

/**
 * Notices are laid over the content (fixed at the top), never inserted into the page flow, so showing or
 * dismissing one moves nothing.
 */
export function NoticesProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const nextId = useRef(1);

  const push = useCallback((make: (id: number) => Entry) => {
    const id = nextId.current++;
    setEntries((list) => [...list, make(id)].slice(-MAX_VISIBLE));
    return id;
  }, []);

  const dismiss = useCallback((id: number) => setEntries((list) => list.filter((e) => e.id !== id)), []);

  const api = useMemo<NoticesApi>(
    () => ({
      error: (headline, err, action) => {
        // A request refused after the silent refresh failed means the session is gone; the sign-in screen and its own
        // "session ended" notice already say so, a second red banner for the same fact would only confuse.
        if (err instanceof ApiError && err.status === 401 && err.code === 'not_authenticated') return;
        push((id) => ({
          id,
          kind: 'error',
          report: toErrorReport(headline, err),
          // Busy answers are short and the user needs the sentence, so they start unfolded.
          defaultOpen: (err instanceof ApiError && err.isBusy) || action !== undefined,
          action,
        }));
      },
      ok: (message) => {
        const id = push((i) => ({ id: i, kind: 'ok', headline: message }));
        window.setTimeout(() => dismiss(id), 6000);
      },
      warn: (headline, copyText, body, defaultOpen) =>
        push((id) => ({ id, kind: 'warn', headline, copyText, body, defaultOpen })),
      clear: () => setEntries([]),
    }),
    [push, dismiss],
  );

  return (
    <NoticesContext.Provider value={api}>
      {children}
      <div
        className="fixed top-3 left-1/2 -translate-x-1/2 z-[65] flex flex-col gap-2 pointer-events-none"
        style={{ width: 'min(720px, calc(100vw - 24px))' }}
        data-testid="notice-layer"
      >
        <AnimatePresence initial={false}>
          {entries.map((e) => (
            <motion.div
              key={e.id}
              className="pointer-events-auto"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            >
              {e.kind === 'error' && (
                <ErrorBanner
                  report={e.report}
                  defaultOpen={e.defaultOpen}
                  onDismiss={() => dismiss(e.id)}
                  action={
                    e.action && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          dismiss(e.id);
                          e.action?.onClick();
                        }}
                      >
                        {e.action.label}
                      </Button>
                    )
                  }
                />
              )}
              {e.kind === 'ok' && <Notice tone="ok" headline={e.headline} copyText={e.headline} onDismiss={() => dismiss(e.id)} />}
              {e.kind === 'warn' && (
                <Notice tone="warn" headline={e.headline} copyText={e.copyText} defaultOpen={e.defaultOpen} onDismiss={() => dismiss(e.id)}>
                  {e.body}
                </Notice>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </NoticesContext.Provider>
  );
}

export function useNotices(): NoticesApi {
  const ctx = useContext(NoticesContext);
  if (!ctx) throw new Error('useNotices must be used inside NoticesProvider');
  return ctx;
}
