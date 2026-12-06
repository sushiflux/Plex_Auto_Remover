import { useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Check, Clock, Copy, LogIn, Lock, ServerCrash, Unplug } from 'lucide-react';
import { copyToClipboard } from '../lib/errors';
import { versionLabel } from '../lib/buildInfo';

/** Full-page status screens. Always English, whatever the UI language (UI rules). */
export type StatusCode = 401 | 403 | 404 | 429 | 500 | 503 | 'offline';

interface StatusInfo {
  big: string;
  name: string;
  title: string;
  text: string;
  icon: ReactNode | null;
}

const STATUS: Record<StatusCode, StatusInfo> = {
  401: { big: '401', name: 'Unauthorized', title: 'Sign-in required', text: 'You need to sign in to open this page. Sign in and try again.', icon: <LogIn className="w-5 h-5" /> },
  403: { big: '403', name: 'Forbidden', title: 'Access denied', text: 'Your account does not have permission to open this page. Ask an administrator if you think you should have access.', icon: <Lock className="w-5 h-5" /> },
  404: { big: '404', name: 'Not Found', title: 'Page not found', text: 'The page you are looking for does not exist or has been moved. Check the address or head back to the overview.', icon: null },
  429: { big: '429', name: 'Too Many Requests', title: 'Too many requests', text: 'The server received more requests than it allows in a short time. Wait a minute, then try again.', icon: <Clock className="w-5 h-5" /> },
  500: { big: '500', name: 'Internal Server Error', title: 'Something went wrong', text: 'The server hit an unexpected problem. Nothing you did caused it. Try again in a moment; if it keeps happening, quote the error ID below.', icon: <ServerCrash className="w-5 h-5" /> },
  503: { big: '503', name: 'Service Unavailable', title: 'Service unavailable', text: 'The server is not ready to answer right now. It may still be starting up. Wait a moment, then try again.', icon: <ServerCrash className="w-5 h-5" /> },
  offline: { big: '···', name: 'Offline', title: 'Server not reachable', text: 'The app could not reach its server. Check that the container is running and that your connection is fine, then try again.', icon: <Unplug className="w-5 h-5" /> },
};

export function statusFromHttp(status: number): StatusCode {
  if (status === 0) return 'offline';
  if (status === 401 || status === 403 || status === 404 || status === 429 || status === 500 || status === 503) return status;
  return status >= 500 ? 500 : 404;
}

interface StatusPageProps {
  code: StatusCode;
  /** Button back to the overview. */
  onBack: () => void;
  errorId?: string;
  /** Technical line shown under the text (server message, code). */
  detail?: string;
}

const RINGS = [260, 380, 500, 620];

export function StatusPage({ code, onBack, errorId, detail }: StatusPageProps) {
  const s = STATUS[code];
  const [copied, setCopied] = useState(false);
  const meta = [`Error ${code === 'offline' ? 'offline' : code}`, s.name, versionLabel()].join(' · ');
  const full = [meta, detail, errorId ? `Error ID: ${errorId}` : '', `Time: ${new Date().toISOString()}`, `URL: ${window.location.href}`].filter(Boolean).join('\n');

  const copy = async () => {
    if (await copyToClipboard(full)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const strip = [0, 1, 2, 3, 4].map((i) => {
    if (i === 2) {
      return code === 404 ? <i key={i} className="gone" /> : <i key={i} className="text-[var(--c-accent-text)]">{s.icon}</i>;
    }
    return <i key={i} />;
  });

  return (
    <div className="status" lang="en" data-testid={`status-${code}`}>
      <svg className="bg-lines" width="100%" height="100%" fill="none" stroke="var(--c-border)" aria-hidden="true">
        {RINGS.map((r) => (
          <circle key={r} cx="50%" cy="50%" r={r} />
        ))}
      </svg>
      <motion.div
        className="relative max-w-[640px]"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 220, damping: 26 }}
      >
        <div className="st-strip" aria-hidden="true">
          {strip}
        </div>
        <div className="big">{s.big}</div>
        <h1>{s.title}</h1>
        <p className="lead">{s.text}</p>
        <button type="button" className="btn btn-primary" onClick={onBack}>
          <ArrowLeft className="w-4 h-4" />
          Back to overview
        </button>
        <div className="code mono">
          {meta}
          {errorId && <span className="block mt-1">Error ID: {errorId}</span>}
          {detail && <span className="block mt-1">{detail}</span>}
        </div>
        {(code === 500 || code === 503 || code === 'offline') && (
          <button type="button" className="btn btn-text sm mt-2" onClick={() => void copy()}>
            <span className="grid">
              <span style={{ gridArea: '1 / 1' }} className={`inline-flex items-center gap-1.5 ${copied ? 'invisible' : ''}`}>
                <Copy className="w-3.5 h-3.5" /> Copy details
              </span>
              <span style={{ gridArea: '1 / 1' }} className={`inline-flex items-center gap-1.5 ${copied ? '' : 'invisible'}`}>
                <Check className="w-3.5 h-3.5" /> Copied
              </span>
            </span>
          </button>
        )}
      </motion.div>
    </div>
  );
}
