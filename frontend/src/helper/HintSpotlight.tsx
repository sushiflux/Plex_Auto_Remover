import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../components/Button';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useLang } from '../hooks/usePrefs';
import { fill } from '../lib/format';
import { findHintTarget } from './hints';

interface HintSpotlightProps {
  /** Hint ids that were present when the tour started. */
  steps: string[];
  onClose: () => void;
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const PAD = 4;
const GAP = 14;
const MARGIN = 12;

/**
 * Hint tour, variant A: the page dims, a spotlight sits on the real control, a card below it names the control
 * (step x of y, next, skip). The spotlight follows scrolling and resizing, the card stays inside the window,
 * and a control that is not on the page any more is skipped.
 */
export function HintSpotlight({ steps, onClose }: HintSpotlightProps) {
  const { t } = useLang();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardPos, setCardPos] = useState<{ left: number; top: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  useFocusTrap(cardRef, true, nextRef);

  const id = steps[index];
  const text = t.helper.hints[id];
  const last = index === steps.length - 1;

  // Find the next step whose control is still there.
  const advance = (from: number, dir: 1 | -1): number | null => {
    for (let i = from; i >= 0 && i < steps.length; i += dir) if (findHintTarget(steps[i])) return i;
    return null;
  };

  const go = (dir: 1 | -1) => {
    const target = advance(index + dir, dir);
    if (target === null) {
      if (dir === 1) onClose();
      return;
    }
    setIndex(target);
  };

  // Bring the control into view when a step starts.
  useEffect(() => {
    const el = findHintTarget(id);
    if (!el) {
      go(1);
      return;
    }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' as ScrollBehavior });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Follow the control every frame while the tour is open (cheap, and covers scroll, resize and layout changes).
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const el = findHintTarget(id);
      if (!el) {
        setRect(null);
      } else {
        const r = el.getBoundingClientRect();
        setRect((prev) =>
          prev && prev.left === r.left && prev.top === r.top && prev.width === r.width && prev.height === r.height
            ? prev
            : { left: r.left, top: r.top, width: r.width, height: r.height },
        );
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [id]);

  // Keep a vanished control from leaving the tour stuck.
  useEffect(() => {
    if (rect !== null) return;
    const timer = window.setTimeout(() => {
      if (!findHintTarget(id)) go(1);
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rect === null, id]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || !rect) return;
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(MARGIN, Math.min(rect.left + rect.width - cw, vw - cw - MARGIN));
    const below = rect.top + rect.height + PAD + GAP;
    const above = rect.top - PAD - GAP - ch;
    let top: number;
    if (below + ch <= vh - MARGIN) top = below;
    else if (above >= MARGIN) top = above;
    else top = Math.max(MARGIN, vh - ch - MARGIN); // control too big for either side: dock at the bottom edge
    setCardPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  }, [rect, index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, onClose]);

  if (!text) return null;

  return createPortal(
    <>
      {/* Blocks clicks on the dimmed page while the tour is open. */}
      <div className="fixed inset-0" style={{ zIndex: 70 }} aria-hidden="true" />
      {rect && <div className="spot" style={{ left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }} aria-hidden="true" />}
      <div
        ref={cardRef}
        className="hcard"
        role="dialog"
        aria-label={fill(t.helper.hintLabel, { n: index + 1, total: steps.length })}
        style={{ left: cardPos?.left ?? -9999, top: cardPos?.top ?? -9999, visibility: cardPos ? 'visible' : 'hidden' }}
        data-testid="hint-card"
      >
        <h3>{text[0]}</h3>
        <p>{text[1]}</p>
        <div className="ft">
          <span className="cnt">{fill(t.helper.stepOf, { n: index + 1, total: steps.length })}</span>
          <div className="flex gap-1">
            <Button variant="text-neutral" size="sm" onClick={onClose}>
              {t.helper.skip}
            </Button>
            <Button ref={nextRef} variant="primary" size="sm" onClick={() => (last ? onClose() : go(1))}>
              {last ? t.helper.done : t.helper.next}
            </Button>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
