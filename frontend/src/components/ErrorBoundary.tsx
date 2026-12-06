import { Component, type ErrorInfo, type ReactNode } from 'react';
import { copyToClipboard } from '../lib/errors';
import { getBuildInfo, isDevBuild, setBuildInfo, versionLabel } from '../lib/buildInfo';

/**
 * Root error boundary (render and lifecycle errors only; event handlers and async code report through the
 * notices). Always English and independent of the app's theme tokens, so it stays legible even when theming
 * is what broke.
 *
 * Dev build (Dev channel or `vite dev`): full diagnostic console, fixed dark, with stack frames, component
 * stack and environment. Every other build: a calm page with a concrete message, expandable technical details
 * and a reload button. Both have a copy button with the complete text.
 */
interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
  info: ErrorInfo | null;
  copied: boolean;
  tab: 'stack' | 'components' | 'environment';
  selectedFrame: number | null;
  showDetails: boolean;
}

interface Frame {
  fn: string;
  file: string;
  line: number | null;
  col: number | null;
  raw: string;
}

/** Parses Chromium ("at fn (file:1:2)") and Firefox/Safari ("fn@file:1:2") stack lines. */
export function parseStack(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split('\n')) {
    const raw = line.trim();
    let m = raw.match(/^at\s+(?:async\s+)?(.*?)\s+\((.*?):(\d+):(\d+)\)$/);
    if (!m) m = raw.match(/^at\s+()(.*?):(\d+):(\d+)$/);
    if (!m) m = raw.match(/^(.*?)@(.*?):(\d+):(\d+)$/);
    if (m) frames.push({ fn: m[1] || '(anonymous)', file: m[2], line: Number(m[3]), col: Number(m[4]), raw });
  }
  return frames;
}

const dark = { page: '#0b0f17', card: '#111827', line: '#263244', text: '#f1f5f9', muted: '#94a3b8', accent: '#f59e0b', danger: '#f87171' };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, info: null, copied: false, tab: 'stack', selectedFrame: null, showDetails: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ error, info });
    // A crash before the app loaded its version: ask once, so the Dev channel still gets its console.
    if (!getBuildInfo()) {
      fetch('/api/meta')
        .then((r) => (r.ok ? r.json() : null))
        .then((meta) => {
          if (meta) {
            setBuildInfo(meta);
            this.forceUpdate();
          }
        })
        .catch(() => undefined);
    }
  }

  private fullText(): string {
    const { error, info } = this.state;
    const frames = parseStack(error?.stack);
    return [
      `Error: ${error?.name ?? 'Error'}: ${error?.message ?? 'Unknown error'}`,
      `Thrown in: ${frames[0]?.fn ?? 'unknown'}`,
      `App: ${versionLabel()}`,
      `Time: ${new Date().toISOString()}`,
      `URL: ${window.location.href}`,
      `User agent: ${navigator.userAgent}`,
      `Viewport: ${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}x`,
      `Stack:\n${error?.stack ?? ''}`,
      `Component stack:${info?.componentStack ?? ''}`,
    ].join('\n');
  }

  private copy = async () => {
    if (await copyToClipboard(this.fullText())) {
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 1800);
    }
  };

  private copyButton(style: 'dark' | 'calm') {
    const base = { minWidth: 150, padding: '10px 16px', borderRadius: 6, fontSize: 14, fontWeight: 600, cursor: 'pointer' } as const;
    return (
      <button
        type="button"
        onClick={this.copy}
        style={{ ...base, background: 'transparent', color: style === 'dark' ? dark.text : '#1e293b', border: `1px solid ${style === 'dark' ? '#64748b' : '#64748b'}` }}
      >
        {this.state.copied ? 'Copied' : 'Copy details'}
      </button>
    );
  }

  render() {
    const { error, info, tab, selectedFrame, showDetails } = this.state;
    if (!error) return this.props.children;
    const frames = parseStack(error.stack);

    if (!isDevBuild()) {
      return (
        <div role="alert" style={{ minHeight: '100vh', background: '#f1f5f9', color: '#0f172a', display: 'grid', placeItems: 'start center', padding: '12vh 16px 24px', fontFamily: 'system-ui, sans-serif' }}>
          <div style={{ width: 'min(560px, 100%)', background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 10, padding: 24 }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>Something went wrong</h1>
            <p style={{ margin: '10px 0 0', color: '#334155', lineHeight: 1.5 }}>
              The page could not be displayed because the app hit an unexpected error: <b style={{ overflowWrap: 'anywhere' }}>{error.message || 'unknown error'}</b>. Reloading usually fixes it. Your data on the server is not affected.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '18px 0 12px' }}>
              <button type="button" onClick={() => window.location.reload()} style={{ minWidth: 150, padding: '10px 16px', borderRadius: 6, fontSize: 14, fontWeight: 600, cursor: 'pointer', background: '#a35f00', color: '#ffffff', border: '1px solid #a35f00' }}>
                Reload page
              </button>
              {this.copyButton('calm')}
            </div>
            <button type="button" aria-expanded={showDetails} onClick={() => this.setState({ showDetails: !showDetails })} style={{ background: 'none', border: 0, padding: '6px 0', color: '#8a5200', fontWeight: 600, cursor: 'pointer', fontSize: 14 }}>
              {showDetails ? '▾' : '▸'} Technical details
            </button>
            {showDetails && (
              <pre style={{ margin: '8px 0 0', padding: 12, background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text' }}>
                {this.fullText()}
              </pre>
            )}
          </div>
        </div>
      );
    }

    // Dev: full diagnostic console, deliberately fixed dark and not theme-aware.
    const tabBtn = (id: State['tab'], label: string) => (
      <button
        key={id}
        type="button"
        role="tab"
        aria-selected={tab === id}
        onClick={() => this.setState({ tab: id })}
        style={{ padding: '10px 16px', background: 'none', border: 0, borderBottom: `2px solid ${tab === id ? dark.accent : 'transparent'}`, color: tab === id ? dark.text : dark.muted, fontWeight: 600, cursor: 'pointer', fontSize: 14 }}
      >
        {label}
      </button>
    );
    return (
      <div role="alert" style={{ minHeight: '100vh', background: dark.page, color: dark.text, padding: 20, fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ maxWidth: 1100, margin: '0 auto', border: `1px solid ${dark.line}`, borderRadius: 8, background: dark.card, padding: 24 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: dark.accent, letterSpacing: '.06em' }}>DEV DIAGNOSTICS · {versionLabel()}</div>
          <h1 style={{ margin: '6px 0 0', fontSize: 22, color: dark.danger }}>{error.name}: {error.message}</h1>
          <p style={{ margin: '8px 0 0', color: dark.muted, fontSize: 14 }}>
            Thrown in <code style={{ color: dark.text }}>{frames[0]?.fn ?? 'unknown'}</code>
            {frames[0]?.line ? <> at <code style={{ color: dark.text }}>{frames[0].file.split('/').pop()}:{frames[0].line}:{frames[0].col}</code></> : null}
          </p>
          <div style={{ display: 'flex', gap: 10, margin: '16px 0' }}>
            <button type="button" onClick={() => window.location.reload()} style={{ minWidth: 150, padding: '10px 16px', borderRadius: 6, fontSize: 14, fontWeight: 600, cursor: 'pointer', background: dark.accent, color: '#0f172a', border: `1px solid ${dark.accent}` }}>
              Reload page
            </button>
            {this.copyButton('dark')}
          </div>
          <div role="tablist" style={{ display: 'flex', borderBottom: `1px solid ${dark.line}` }}>
            {tabBtn('stack', `Stack frames (${frames.length})`)}
            {tabBtn('components', 'Component stack')}
            {tabBtn('environment', 'Environment')}
          </div>
          <div style={{ paddingTop: 14, maxHeight: '55vh', overflow: 'auto', fontSize: 13 }}>
            {tab === 'stack' && (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {frames.length === 0 && <li style={{ color: dark.muted }}>No parsable frames. Raw stack:<pre style={{ whiteSpace: 'pre-wrap' }}>{error.stack}</pre></li>}
                {frames.map((f, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => this.setState({ selectedFrame: selectedFrame === i ? null : i })}
                      style={{ width: '100%', textAlign: 'left', background: selectedFrame === i ? '#1e293b' : 'none', border: 0, borderBottom: `1px solid ${dark.line}`, padding: '8px 10px', color: dark.text, cursor: 'pointer', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13 }}
                    >
                      <span style={{ color: dark.accent }}>{f.fn}</span>
                      <span style={{ color: dark.muted }}> {f.file.split('/').pop()}:{f.line}:{f.col}</span>
                      {selectedFrame === i && <div style={{ marginTop: 6, color: dark.muted, overflowWrap: 'anywhere', userSelect: 'text' }}>{f.file}:{f.line}:{f.col}</div>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {tab === 'components' && <pre style={{ margin: 0, whiteSpace: 'pre-wrap', color: dark.muted, userSelect: 'text' }}>{info?.componentStack?.trim() || 'No component stack available.'}</pre>}
            {tab === 'environment' && (
              <pre style={{ margin: 0, whiteSpace: 'pre-wrap', color: dark.muted, overflowWrap: 'anywhere', userSelect: 'text' }}>
                {[`App: ${versionLabel()}`, `URL: ${window.location.href}`, `User agent: ${navigator.userAgent}`, `Viewport: ${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}x`, `Language: ${navigator.language}`, `Time: ${new Date().toISOString()}`].join('\n')}
              </pre>
            )}
          </div>
        </div>
      </div>
    );
  }
}
