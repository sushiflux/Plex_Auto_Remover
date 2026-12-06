// Sets the kind and PIN state of the demo Plex users directly in the demo database.
// plex.tv is not reachable for a made-up server, so Home/Shared kinds and the PIN prompt cannot come from a scan.
// Usage: node patch-db.mjs <path to plex-auto-remover.db>
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2]);
db.exec('PRAGMA busy_timeout=5000');
db.exec("update PlexAccounts set Kind='home', PinProtected=1, StateStatus='pinRequired' where AccountId=2");
db.exec("update PlexAccounts set Kind='shared', StateStatus='ok' where AccountId in (3,4)");
db.close();
