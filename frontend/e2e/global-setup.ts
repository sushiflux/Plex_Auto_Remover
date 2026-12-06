import fs from 'node:fs';
import { STATE_DIR } from './helpers/env';

/** Every run starts without leftovers of an earlier run (sessions of another instance, pacing journal). */
export default function globalSetup(): void {
  fs.rmSync(STATE_DIR, { recursive: true, force: true });
  fs.mkdirSync(STATE_DIR, { recursive: true });
}
