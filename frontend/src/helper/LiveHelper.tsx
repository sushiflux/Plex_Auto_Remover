import { useCallback, useEffect, useRef, useState } from 'react';
import { useDialogOpen } from '../lib/dialogLock';
import { HintSpotlight } from './HintSpotlight';
import { IntroDialog } from './IntroDialog';
import { helperEvents } from './helperEvents';
import { findHintTarget, helperSeen, hintIdsFor } from './hints';

interface LiveHelperProps {
  /** Id of the main screen currently shown (see hints.ts), or null while there is none. */
  screenId: string | null;
  /** False while loading, on status screens and when another full screen owns the page. */
  ready: boolean;
}

type Mode = { kind: 'idle' } | { kind: 'intro' } | { kind: 'hints'; steps: string[]; screen: string };

/**
 * The live helper: intro on first start, spotlight hints on the first visit of every main screen, and both
 * again on request. It waits while a dialog owns the screen and never shows hints for controls that are absent.
 */
export function LiveHelper({ screenId, ready }: LiveHelperProps) {
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [resetTick, setResetTick] = useState(0);
  const dialogOpen = useDialogOpen();
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const collectSteps = useCallback((id: string): string[] => hintIdsFor(id).filter((h) => findHintTarget(h) !== null), []);

  const startHints = useCallback(
    (id: string) => {
      const steps = collectSteps(id);
      if (steps.length > 0) setMode({ kind: 'hints', steps, screen: id });
      return steps.length > 0;
    },
    [collectSteps],
  );

  // "?" button and reset events.
  useEffect(() => {
    const onHints = () => {
      if (screenId && modeRef.current.kind === 'idle') startHints(screenId);
    };
    const onReset = () => {
      setMode({ kind: 'idle' });
      setResetTick((n) => n + 1);
    };
    window.addEventListener(helperEvents.HINTS_EVENT, onHints);
    window.addEventListener(helperEvents.RESET_EVENT, onReset);
    return () => {
      window.removeEventListener(helperEvents.HINTS_EVENT, onHints);
      window.removeEventListener(helperEvents.RESET_EVENT, onReset);
    };
  }, [screenId, startHints]);

  // A tour belongs to the screen it started on; leaving that screen ends it.
  useEffect(() => {
    if (mode.kind === 'hints' && mode.screen !== screenId) setMode({ kind: 'idle' });
  }, [mode, screenId]);

  // First start: intro. Afterwards: the hints of each screen on its first visit.
  useEffect(() => {
    if (!ready || !screenId || dialogOpen || mode.kind !== 'idle') return;
    if (!helperSeen.intro()) {
      setMode({ kind: 'intro' });
      return;
    }
    if (helperSeen.hints(screenId)) return;
    // Give the page a moment to lay out its controls.
    const timer = window.setTimeout(() => {
      if (modeRef.current.kind !== 'idle') return;
      helperSeen.markHints(screenId);
      startHints(screenId);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [ready, screenId, dialogOpen, mode.kind, startHints, resetTick]);

  const closeIntro = useCallback(() => {
    helperSeen.markIntro();
    setMode({ kind: 'idle' });
  }, []);

  const closeHints = useCallback(() => {
    if (modeRef.current.kind === 'hints') helperSeen.markHints(modeRef.current.screen);
    setMode({ kind: 'idle' });
  }, []);

  if (mode.kind === 'intro') return <IntroDialog onClose={closeIntro} />;
  if (mode.kind === 'hints') return <HintSpotlight key={mode.screen} steps={mode.steps} onClose={closeHints} />;
  return null;
}
