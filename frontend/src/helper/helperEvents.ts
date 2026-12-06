/**
 * Small event bridge so any component (the page header's "?" button, the account page in phase 2) can talk to
 * the live helper without importing it.
 */
const HINTS_EVENT = 'par:helper-hints';
const RESET_EVENT = 'par:helper-reset';

/** Show the hints of the current screen again. */
export function requestHints(): void {
  window.dispatchEvent(new Event(HINTS_EVENT));
}

export const helperEvents = { HINTS_EVENT, RESET_EVENT };
