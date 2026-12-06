import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CheckCircle2, FlaskConical, Film, HelpCircle, SearchCheck, ShieldCheck, Users, X } from 'lucide-react';
import { Button } from '../components/Button';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useLang } from '../hooks/usePrefs';
import { fill } from '../lib/format';
import { setDialog } from '../lib/router';

const ICONS = [Film, SearchCheck, Users, ShieldCheck, FlaskConical, HelpCircle];

/**
 * Intro, variant B: fixed-size dialog with the step list on the left. Five to six steps, opens once by itself;
 * "Skip", the corner X and Esc always end it.
 */
export function IntroDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLang();
  const steps = t.helper.intro;
  const [n, setN] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  // The primary action gets the focus, not the corner X (Enter then simply goes on).
  useFocusTrap(ref, true, nextRef);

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

  const step = steps[n];
  const Icon = ICONS[n] ?? HelpCircle;
  const last = n === steps.length - 1;

  return createPortal(
    <div className="scrim center" style={{ zIndex: 70 }}>
      <div ref={ref} className="intro" role="dialog" aria-modal="true" aria-label={fill(t.helper.introLabel, { n: n + 1, total: steps.length })}>
        <div className="notch">
          <button type="button" aria-label={t.helper.closeIntro} onClick={onClose}>
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="rail-s" aria-hidden="true">
          {steps.map((s, i) => (
            <div key={s.short} className={i === n ? 'on' : i < n ? 'done' : ''}>
              <span className="n">{i < n ? <Check className="w-3.5 h-3.5" /> : i + 1}</span>
              {s.short}
            </div>
          ))}
        </div>
        <div className="body">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={n}
              className="flex-1 min-h-0 flex flex-col"
              initial={{ opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.14 }}
            >
              <span className="avatar !w-11 !h-11 mb-3.5">
                <Icon className="w-5 h-5" />
              </span>
              <h2 className="text-lg font-semibold pr-10">{step.title}</h2>
              <div className="tx">
                {step.text}
                {last && (
                  <ul className="mt-3 space-y-1.5 text-[13px]">
                    <li className="flex gap-2 items-start">
                      <CheckCircle2 className="w-3.5 h-3.5 mt-1 shrink-0 text-[var(--c-success)]" />
                      {t.helper.escNote}
                    </li>
                    <li className="flex gap-2 items-start">
                      <CheckCircle2 className="w-3.5 h-3.5 mt-1 shrink-0 text-[var(--c-success)]" />
                      {t.helper.resetNote}
                    </li>
                  </ul>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
          <div className="flex items-center justify-between flex-wrap gap-2 mt-3">
            <Button variant="text-neutral" onClick={onClose}>
              {t.helper.skip}
            </Button>
            <span className="text-xs font-semibold muted whitespace-nowrap">{fill(t.helper.stepOf, { n: n + 1, total: steps.length })}</span>
            <div className="flex gap-2">
              {last && (
                <Button
                  variant="text"
                  onClick={() => {
                    onClose();
                    setDialog('manual', true);
                  }}
                >
                  {t.helper.openManual}
                </Button>
              )}
              {n > 0 && (
                <Button variant="outline" onClick={() => setN(n - 1)}>
                  {t.helper.back}
                </Button>
              )}
              <Button ref={nextRef} variant="primary" onClick={() => (last ? onClose() : setN(n + 1))}>
                {last ? t.helper.start : t.helper.next}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
