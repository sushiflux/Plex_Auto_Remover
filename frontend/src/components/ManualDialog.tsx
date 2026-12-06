import { useEffect, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { ApiError, apiBlob } from '../api/client';
import { ensureSession } from '../api/session';
import { Modal } from './Modal';
import { useNotices } from '../hooks/useNotices';
import { useLang } from '../hooks/usePrefs';
import { manualAnchorFor, manualUrl } from '../lib/manualAnchors';
import { setDialog, useRoute } from '../lib/router';

/** The PDF manual in our own window, in the UI language, opened at the section of the page the user is on. */
export function ManualDialog({ open }: { open: boolean }) {
  const { t, lang } = useLang();
  const route = useRoute();
  const notify = useNotices();
  const anchor = manualAnchorFor(route);
  const close = () => setDialog('manual', false);
  const frameKey = `${lang}-${anchor}`;

  // The browser loads the PDF without any retry logic: make sure the access ticket is valid right before it does.
  const [readyKey, setReadyKey] = useState<string | null>(null);
  useEffect(() => {
    if (!open) {
      setReadyKey(null);
      return;
    }
    let cancelled = false;
    ensureSession()
      .then(() => !cancelled && setReadyKey(frameKey))
      .catch((err) => {
        // A lost session already shows its own notice and the login.
        if (!cancelled && !(err instanceof ApiError && err.code === 'not_authenticated')) notify.error(t.errors.manualOpenFailed, err);
      });
    return () => {
      cancelled = true;
    };
  }, [open, frameKey, notify, t]);

  // The download goes through the session-aware client (silent refresh and one repeat on 401) and is saved from memory,
  // so an access ticket that ran out a moment ago never lands the tab on a JSON error page. The link stays a real link.
  const downloading = useRef(false);
  const download = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (downloading.current) return;
    downloading.current = true;
    apiBlob(`/api/manual/${lang}?download=true`)
      .then(({ blob, fileName }) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName ?? `Plex-Auto-Remover-${lang}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      })
      .catch((err) => {
        // A lost session already shows its own notice and the login.
        if (!(err instanceof ApiError && err.code === 'not_authenticated')) notify.error(t.errors.manualDownloadFailed, err);
      })
      .finally(() => {
        downloading.current = false;
      });
  };
  return (
    <Modal open={open} onClose={close} labelledBy="manual-title" centered className="!p-0 overflow-hidden !w-[min(1024px,100%)] h-[88vh]">
      <div className="px-5 py-3.5 pr-16 border-b border-[var(--c-border)] flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2.5">
          <BookOpen className="w-5 h-5 text-[var(--c-accent-text)]" />
          <h2 id="manual-title" className="text-base font-semibold">
            {t.common.manualTitle}
          </h2>
        </div>
        <a href={`/api/manual/${lang}?download=true`} onClick={download} className="btn btn-outline sm">
          {t.common.manualDownload}
        </a>
      </div>
      {readyKey === frameKey ? (
        <iframe key={frameKey} src={manualUrl(lang, anchor)} title={t.common.manualTitle} className="w-full flex-1 border-0 bg-[var(--c-bg)]" data-anchor={anchor ?? ''} />
      ) : (
        <div className="w-full flex-1 bg-[var(--c-bg)]" aria-busy="true" />
      )}
    </Modal>
  );
}
