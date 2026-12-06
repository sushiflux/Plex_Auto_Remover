import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from '../lib/errors';
import { useLang } from '../hooks/usePrefs';

interface CopyButtonProps {
  /** Complete text to copy, resolved at click time. */
  getText: () => string;
  className?: string;
  /** Own label instead of "Copy" (the confirmation stays "Copied"). */
  label?: string;
  /** Framed neutral button instead of the frameless text button. */
  outline?: boolean;
}

/**
 * "Kopieren" / "Copied" button. Both labels are stacked in one grid cell so the confirmation
 * never changes the button's width and nothing around it moves.
 */
export function CopyButton({ getText, className, label, outline }: CopyButtonProps) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onClick = async () => {
    const ok = await copyToClipboard(getText());
    if (!ok) return;
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`btn ${outline ? 'btn-outline' : 'btn-text'} sm shrink-0 ${className ?? ''}`}
      aria-label={t.common.copyAria}
    >
      <span className="grid">
        <span style={{ gridArea: '1 / 1' }} className={`inline-flex items-center gap-1.5 ${copied ? 'invisible' : ''}`}>
          <Copy className="w-3.5 h-3.5" />
          {label ?? t.common.copy}
        </span>
        <span
          style={{ gridArea: '1 / 1' }}
          className={`inline-flex items-center gap-1.5 ${copied ? '' : 'invisible'}`}
          aria-live="polite"
        >
          <Check className="w-3.5 h-3.5" />
          {t.common.copied}
        </span>
      </span>
    </button>
  );
}
