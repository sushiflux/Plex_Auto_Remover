// Minimal fake Plex Media Server for the end-to-end suite (scan, candidates, keep, deletion).
//
// Usage: node fake-plex.mjs [port]
// Port 0 or none picks a free port; the chosen one is printed as "listening <port>". Binds to 127.0.0.1 only.
// Only invented titles.
//
// Plex endpoints need the header X-Plex-Token: FAKE-OWNER-TOKEN. Control endpoints for the tests need no token:
//   GET /__log      every Plex request seen since the last reset
//   GET /__reset    forget deletions and added views, allow media deletion again, clear the log
//   GET /__view     add a play to the history: ?key=<ratingKey>&account=<id>&daysAgo=<n>
//   GET /__nodelete the server stops allowing media deletion (Plex setting "Allow media deletion")
//   GET /__deleted  rating keys deleted through the API
import http from 'node:http';

export const TOKEN = 'FAKE-OWNER-TOKEN';

const now = Math.floor(Date.now() / 1000);
const day = 86400;
const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;

const movies = [
  { ratingKey: '101', guid: 'plex://movie/aaa101', type: 'movie', title: 'Old Unwatched', year: 2001, thumb: '/library/metadata/101/thumb/1', addedAt: now - 400 * day,
    Media: [{ Part: [{ file: '/data/movies/Old Unwatched (2001)/Old Unwatched (2001) - cd1.mkv', size: 4 * GB }, { file: '/data/movies/Old Unwatched (2001)/Old Unwatched (2001) - cd2.mkv', size: 3 * GB }] }] },
  { ratingKey: '102', guid: 'plex://movie/aaa102', type: 'movie', title: 'Owner Recent', year: 2015, addedAt: now - 400 * day, lastViewedAt: now - 5 * day, viewCount: 1,
    Media: [{ Part: [{ file: '/data/movies/Owner Recent (2015)/Owner Recent (2015).mkv', size: GB }] }] },
  { ratingKey: '103', guid: 'plex://movie/aaa103', type: 'movie', title: 'Owner In Progress', year: 2012, addedAt: now - 400 * day, lastViewedAt: now - 300 * day, viewOffset: 5000,
    Media: [{ Part: [{ file: '/data/movies/Owner In Progress (2012)/Owner In Progress (2012).mkv', size: GB }] }] },
  { ratingKey: '104', guid: 'plex://movie/aaa104', type: 'movie', title: 'Anna Recent', year: 2018, addedAt: now - 400 * day,
    Media: [{ Part: [{ file: '/data/movies/Anna Recent (2018)/Anna Recent (2018).mkv', size: GB }] }] },
  { ratingKey: '105', guid: 'plex://movie/aaa105', type: 'movie', title: 'Paper Lanterns', year: 2010, thumb: '/library/metadata/105/thumb/1', addedAt: now - 500 * day,
    Media: [{ Part: [{ file: '/data/movies/Paper Lanterns (2010)/Paper Lanterns (2010).mkv', size: 12 * GB }] }] },
  { ratingKey: '106', guid: 'plex://movie/aaa106', type: 'movie', title: 'Midnight Orchard', year: 1998, addedAt: now - 600 * day,
    Media: [{ Part: [{ file: '/data/movies/Midnight Orchard (1998)/Midnight Orchard (1998).mkv', size: 2 * GB }] }] },
];
const shows = [
  { ratingKey: '3001', guid: 'plex://show/bbb3001', type: 'show', title: 'Flat Show', year: 2008, addedAt: now - 500 * day, thumb: '/library/metadata/3001/thumb/2' },
  { ratingKey: '3002', guid: 'plex://show/bbb3002', type: 'show', title: 'Kept Show', year: 2009, addedAt: now - 500 * day, Label: [{ tag: 'keep' }] },
];
const episodes = [
  { ratingKey: '5001', type: 'episode', title: 'E1', grandparentRatingKey: '3001', addedAt: now - 500 * day, Media: [{ Part: [{ file: '/data/tv/Flat Show/Flat Show - S01E01.mkv', size: 300 * MB }] }] },
  { ratingKey: '5002', type: 'episode', title: 'E2', grandparentKey: '/library/metadata/3001', addedAt: now - 500 * day, Media: [{ Part: [{ file: '/data/tv/Flat Show/Flat Show - S01E02.mkv', size: 400 * MB }] }] },
  { ratingKey: '5101', type: 'episode', title: 'K1', grandparentRatingKey: '3002', addedAt: now - 500 * day, Media: [{ Part: [{ file: '/data/tv/Kept Show/K1.mkv', size: 50 * MB }] }] },
];
const baseHistory = [
  { ratingKey: '104', accountID: 7, viewedAt: now - 2 * day, type: 'movie' },
  { ratingKey: '5001', accountID: 7, viewedAt: now - 200 * day, type: 'episode', grandparentKey: '/library/metadata/3001' },
  { ratingKey: '101', accountID: 1, viewedAt: now - 380 * day, type: 'movie' },
];

let history = [...baseHistory];
let deleted = new Set();
let allowMediaDeletion = true;
let log = [];

/** At most two items per page, to exercise the app's paging. */
function page(req, items, extra = {}) {
  const url = new URL(req.url, 'http://x');
  const start = Number(req.headers['x-plex-container-start'] ?? url.searchParams.get('X-Plex-Container-Start') ?? 0);
  const size = Number(req.headers['x-plex-container-size'] ?? url.searchParams.get('X-Plex-Container-Size') ?? 1000);
  const slice = items.slice(start, start + Math.min(size, 2));
  return { MediaContainer: { offset: start, size: slice.length, totalSize: items.length, ...extra, Metadata: slice } };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const json = (o, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(o));
  };

  if (p === '/__log') return json(log);
  if (p === '/__deleted') return json([...deleted]);
  if (p === '/__reset') {
    deleted = new Set();
    history = [...baseHistory];
    allowMediaDeletion = true;
    log = [];
    return json({ ok: true });
  }
  if (p === '/__view') {
    // someone watches an item after the scan: /__view?key=101&account=1&daysAgo=1
    const key = url.searchParams.get('key');
    const item = [...movies, ...episodes].find((x) => x.ratingKey === key);
    history.push({ ratingKey: key, accountID: Number(url.searchParams.get('account') ?? 1), viewedAt: now - Number(url.searchParams.get('daysAgo') ?? 0) * day, type: item?.type ?? 'movie' });
    return json({ ok: true });
  }
  if (p === '/__nodelete') {
    allowMediaDeletion = false;
    return json({ ok: true });
  }

  log.push(`${req.method} ${req.url} token=${req.headers['x-plex-token'] ? 'yes' : 'no'}`);
  if (req.headers['x-plex-token'] !== TOKEN) return json({}, 401);

  if (p === '/') {
    return json({ MediaContainer: { friendlyName: 'Fake Plex', machineIdentifier: 'fake123', version: '1.43.0.1000', platform: 'Linux', allowMediaDeletion } });
  }
  if (p === '/accounts') return json({ MediaContainer: { Account: [{ id: 1, name: 'owner' }, { id: 7, name: 'anna' }, { id: 8, name: '' }] } });
  if (p === '/library/sections') {
    return json({
      MediaContainer: {
        Directory: [
          { key: '1', title: 'Filme', type: 'movie', Location: [{ path: '/data/movies' }] },
          { key: '2', title: 'Serien', type: 'show', Location: [{ path: '/data/tv' }] },
        ],
      },
    });
  }
  if (p === '/library/sections/1/label') return json({ MediaContainer: { Directory: [] } });
  if (p === '/library/sections/2/label') return json({ MediaContainer: { Directory: [{ key: '9', title: 'keep' }] } });

  const live = (arr) => arr.filter((x) => !deleted.has(x.ratingKey) && !deleted.has(x.grandparentRatingKey ?? ''));
  // Like the real server, the list leaves out labels; only the full metadata of an item has them.
  const noLabels = (arr) => arr.map(({ Label, ...rest }) => rest);
  if (p === '/library/sections/1/all') return json(page(req, noLabels(live(movies))));
  if (p === '/library/sections/2/all') {
    const type = url.searchParams.get('type');
    return json(page(req, type === '4' ? noLabels(live(episodes)) : noLabels(live(shows))));
  }
  if (p === '/status/sessions/history/all') {
    const id = url.searchParams.get('metadataItemID');
    const rows = id ? history.filter((h) => h.ratingKey === id || (h.grandparentKey ?? '').endsWith('/' + id)) : history;
    return json(page(req, rows));
  }
  let m = p.match(/^\/library\/metadata\/(\d+)\/allLeaves$/);
  if (m) return json(page(req, live(episodes).filter((e) => (e.grandparentRatingKey ?? e.grandparentKey?.split('/').pop()) === m[1])));
  m = p.match(/^\/library\/metadata\/(\d+)\/thumb\/\d+$/);
  if (m) {
    // 1x1 transparent PNG
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    res.writeHead(200, { 'Content-Type': 'image/png' });
    return res.end(png);
  }
  m = p.match(/^\/library\/metadata\/(\d+)$/);
  if (m) {
    if (req.method === 'DELETE') {
      deleted.add(m[1]);
      res.writeHead(200);
      return res.end();
    }
    const item = [...movies, ...shows, ...episodes].find((x) => x.ratingKey === m[1] && !deleted.has(x.ratingKey));
    return item ? json({ MediaContainer: { size: 1, Metadata: [item] } }) : json({}, 404);
  }
  if (/^\/library\/sections\/\d+\/refresh$/.test(p)) {
    res.writeHead(200);
    return res.end();
  }
  json({}, 404);
});

const port = Number(process.argv[2] ?? 0);
server.listen(port, '127.0.0.1', () => {
  console.log(`listening ${server.address().port}`);
});
