import type { AppMeta } from '../types';

/**
 * Version info shared with code that lives outside React state (error boundary, status pages, copy texts).
 * The app sets it as soon as /api/meta answered.
 */
let current: AppMeta | null = null;

export function setBuildInfo(meta: AppMeta | null): void {
  current = meta;
}

export function getBuildInfo(): AppMeta | null {
  return current;
}

export function versionLabel(): string {
  return current ? `${current.productName} ${current.displayVersion}` : 'Plex Auto Remover (version unknown)';
}

/** The diagnostic console is for the Dev channel (symbol </>) and for `vite dev`. */
export function isDevBuild(): boolean {
  return import.meta.env.DEV || current?.channelSymbol === '</>';
}
