// Demo Plex for documentation screenshots: invented/public-domain titles only. Usage: node fakeplex2.js <port> <de|en>
const http = require("http");
const zlib = require("zlib");
const port = Number(process.argv[2]);
const lang = process.argv[3] || "en";
const now = Math.floor(Date.now() / 1000);
const day = 86400;
const GB = 1024 ** 3;
const L = lang === "de" ? { movies: "Filme", shows: "Serien" } : { movies: "Movies", shows: "TV Shows" };

// accounts: 1 owner Mira, 2 Tom (home), 3 Lena (shared), 4 Jonas (shared)
const movieDefs = [
  // title, year, GB, addedDaysAgo, [[account, daysAgo]]
  ["Nosferatu", 1922, 6.2, 700, []],
  ["Metropolis", 1927, 9.8, 640, [[2, 400]]],
  ["The Cabinet of Dr. Caligari", 1920, 3.1, 610, []],
  ["A Trip to the Moon", 1902, 1.4, 900, [[1, 500]]],
  ["The General", 1926, 5.5, 590, [[3, 300]]],
  ["Sherlock Jr.", 1924, 2.8, 580, []],
  ["Night of the Living Dead", 1968, 7.4, 520, [[1, 260], [4, 380]]],
  ["His Girl Friday", 1940, 8.1, 500, [[2, 150]]],
  ["Charade", 1963, 11.6, 480, [[1, 20]]],
  ["The Gold Rush", 1925, 4.9, 470, []],
  ["Plan 9 from Outer Space", 1957, 5.8, 460, [[4, 210]]],
  ["The Kid", 1921, 3.6, 450, [[3, 330]]],
  ["Safety Last!", 1923, 2.9, 430, []],
  ["Carnival of Souls", 1962, 6.9, 420, [[2, 8]]],
  ["Steamboat Bill, Jr.", 1928, 3.3, 410, [[1, 270]]],
  ["The Phantom of the Opera", 1925, 7.7, 400, []],
  ["D.O.A.", 1949, 6.4, 390, [[3, 190]]],
  ["The Little Shop of Horrors", 1960, 5.2, 380, [[1, 45], [4, 90]]],
  ["Detour", 1945, 4.4, 360, []],
  ["The Lost World", 1925, 8.8, 340, [[2, 120]]],
  ["The Man Who Knew Too Little", 1998, 12.5, 100, []],
  ["Salt and Ember", 2019, 14.2, 700, []],
  ["The Long Quiet Road", 2016, 10.4, 800, []],
  ["Paper Lanterns", 2021, 9.3, 560, [[2, 520]]],
];
const showDefs = [
  // title, episodes, GB/episode, addedDaysAgo, [[acc, daysAgo]]
  ["Harbor Lights", 24, 1.6, 650, [[3, 320]]],
  ["The Quiet Orchard", 12, 2.1, 540, []],
  ["Midnight Telegraph", 18, 1.2, 610, [[2, 400], [4, 410]]],
  ["Cobble Street Detectives", 30, 0.9, 480, [[1, 15]]],
  ["Northern Tide", 10, 3.0, 440, []],
];

const movies = movieDefs.map(([title, year, gb, added], i) => ({
  ratingKey: String(100 + i), type: "movie", title, year, thumb: `/library/metadata/${100 + i}/thumb/1`,
  addedAt: now - added * day,
  Media: [{ Part: [{ file: `/data/movies/${title} (${year})/${title} (${year}).mkv`, size: Math.round(gb * GB) }] }],
}));
const shows = showDefs.map(([title, , , added], i) => ({
  ratingKey: String(3000 + i), type: "show", title, thumb: `/library/metadata/${3000 + i}/thumb/1`, addedAt: now - added * day,
}));
const episodes = [];
showDefs.forEach(([title, n, gb, added], si) => {
  for (let e = 1; e <= n; e++)
    episodes.push({ ratingKey: String(5000 + si * 100 + e), type: "episode", title: `Episode ${e}`, grandparentRatingKey: String(3000 + si),
      addedAt: now - added * day, Media: [{ Part: [{ file: `/data/tv/${title}/${title} - S01E${String(e).padStart(2, "0")}.mkv`, size: Math.round(gb * GB) }] }] });
});
const history = [];
movieDefs.forEach(([, , , , views], i) => views.forEach(([acc, d]) => history.push({ ratingKey: String(100 + i), accountID: acc, viewedAt: now - d * day, type: "movie" })));
showDefs.forEach(([, , , , views], si) => views.forEach(([acc, d]) => history.push({ ratingKey: String(5000 + si * 100 + 1), accountID: acc, viewedAt: now - d * day, type: "episode", grandparentKey: `/library/metadata/${3000 + si}` })));
// Salt and Ember was started (not finished) long ago: protected as "in progress"
movies[21].viewOffset = 4000;
movies[21].lastViewedAt = now - 650 * day;
// Plex label keep on one show
const labels = { "3001": [{ tag: "keep" }] };

// ---- poster PNG (no dependencies) ----
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
function poster(seed) {
  const w = 200, h = 300; const hue = (seed * 47) % 360;
  const hsl = (hh, s, l) => { const a = s * Math.min(l, 1 - l); const f = (n) => { const k = (n + hh / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const t = y / h; let [r, g, b] = hsl((hue + t * 40) % 360, 0.45, 0.22 + 0.22 * (1 - t));
      const dx = x - w / 2, dy = y - h * 0.4, d = Math.sqrt(dx * dx + dy * dy);
      const ring = 38 + (seed % 5) * 6;
      if (Math.abs(d - ring) < 3) { r = 235; g = 225; b = 200; }
      if (y > h * 0.78 && y < h * 0.78 + 3 && x > 30 && x < w - 30) { r = 235; g = 225; b = 200; }
      const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function page(req, items) {
  const url = new URL(req.url, "http://x");
  const start = Number(req.headers["x-plex-container-start"] ?? url.searchParams.get("X-Plex-Container-Start") ?? 0);
  const size = Number(req.headers["x-plex-container-size"] ?? url.searchParams.get("X-Plex-Container-Size") ?? 1000);
  const slice = items.slice(start, start + size);
  return { MediaContainer: { offset: start, size: slice.length, totalSize: items.length, Metadata: slice } };
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x"); const p = url.pathname;
  const json = (o, status = 200) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
  if (req.headers["x-plex-token"] !== "DEMO-TOKEN") return json({}, 401);
  if (p === "/") return json({ MediaContainer: { friendlyName: "Demo Plex Server", machineIdentifier: "demo123", version: "1.42.1", platform: "Linux", allowMediaDeletion: true } });
  if (p === "/accounts") return json({ MediaContainer: { Account: [{ id: 1, name: "Mira" }, { id: 2, name: "Tom" }, { id: 3, name: "Lena" }, { id: 4, name: "Jonas" }, { id: 5, name: "" }] } });
  if (p === "/library/sections") return json({ MediaContainer: { Directory: [
    { key: "1", title: L.movies, type: "movie", Location: [{ path: "/data/movies" }] },
    { key: "2", title: L.shows, type: "show", Location: [{ path: "/data/tv" }] }] } });
  if (p === "/library/sections/1/label") return json({ MediaContainer: { Directory: [] } });
  if (p === "/library/sections/2/label") return json({ MediaContainer: { Directory: [{ key: "9", title: "keep" }] } });
  if (p === "/library/sections/1/all") return json(page(req, movies));
  if (p === "/library/sections/2/all") {
    if (url.searchParams.get("type") === "4") return json(page(req, episodes));
    return json(page(req, shows.map((s) => labels[s.ratingKey] ? { ...s, Label: labels[s.ratingKey] } : s)));
  }
  if (p === "/status/sessions/history/all") return json(page(req, history));
  let m = p.match(/^\/library\/metadata\/(\d+)\/allLeaves$/);
  if (m) return json(page(req, episodes.filter((e) => e.grandparentRatingKey === m[1])));
  m = p.match(/^\/library\/metadata\/(\d+)\/thumb\/\d+$/);
  if (m) { res.writeHead(200, { "Content-Type": "image/png" }); return res.end(poster(Number(m[1]))); }
  m = p.match(/^\/library\/metadata\/(\d+)$/);
  if (m) { const item = [...movies, ...shows, ...episodes].find((x) => x.ratingKey === m[1]); return item ? json({ MediaContainer: { size: 1, Metadata: [item] } }) : json({}, 404); }
  json({}, 404);
});
server.listen(port, "127.0.0.1");
