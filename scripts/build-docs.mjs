// Builds the German and English manual PDFs from the Markdown files with Microsoft Edge (headless).
//
// Special syntax on top of plain Markdown:
//   ## 7. Title {#anchor-id}     heading with a named destination in the PDF (also for ###)
//   ![Caption title](bilder/x.png)   image alone in its paragraph; numbered "Abbildung N:" / "Figure N:"
//   | a | b |  tables;  > [!HINWEIS] / [!NOTE] ... callouts
//   :::html ... :::   raw HTML block (diagrams)
//   --extra <md>=<pdf>   builds additional documents (for example a concept); no anchor check
//
// docs/handbuch/anchors.json lists the anchor ids the app links to (/api/manual/{lang}#nameddest=<id>).
// The build fails when a manual lacks one of them, and every id is written into the PDF as a named destination.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const edgeCandidates = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const edge = edgeCandidates.find((p) => fs.existsSync(p));
if (!edge) {
  console.error('Microsoft Edge not found for PDF rendering.');
  process.exit(1);
}

function parseMarkdown(md) {
  const fmMatch = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  const meta = {};
  let body = md;
  if (fmMatch) {
    for (const line of fmMatch[1].split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx > 0) meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    body = fmMatch[2];
  }
  return { meta, body };
}

function escapeHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function inlineFormat(s) {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(„"])\*([^*\s][^*]*?)\*(?=[\s).,;:!?“"]|$)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(#([a-z0-9-]+)\)/g, '<a href="#$2">$1</a>');
}

/** Splits "Title {#anchor-id}" into the plain title and the optional anchor id. */
function splitAnchor(text) {
  const m = text.match(/^(.*?)\s*\{#([a-z0-9-]+)\}\s*$/);
  return m ? { title: m[1].trim(), anchor: m[2] } : { title: text.trim(), anchor: null };
}

const CALLOUT_LABELS = {
  HINWEIS: 'Hinweis', TIPP: 'Tipp', WARNUNG: 'Warnung', OFFEN: 'Offen', ENTSCHEIDUNG: 'Entscheidung',
  NOTE: 'Note', TIP: 'Tip', WARNING: 'Warning', OPEN: 'Open', DECISION: 'Decision',
};

function tableRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

function renderBody(body, { mdDir, isDe }) {
  const lines = body.split(/\r?\n/);
  const out = [];
  const toc = [];
  const anchors = [];
  let inUl = false;
  let inOl = false;
  let inCallout = false;
  let tableRows = null;
  let figure = 0;

  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };
  const closeTable = () => {
    if (!tableRows) return;
    const [head, ...rest] = tableRows;
    out.push('<table><thead><tr>' + head.map((c) => `<th>${inlineFormat(c)}</th>`).join('') + '</tr></thead><tbody>' +
      rest.map((r) => '<tr>' + r.map((c, i) => `<td${i === 0 && c.length <= 14 ? ' class="nw"' : ''}>${inlineFormat(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
    tableRows = null;
  };
  const closeCallout = () => {
    if (inCallout) { out.push('</div>'); inCallout = false; }
  };
  const idAttr = (anchor) => {
    if (!anchor) return '';
    anchors.push(anchor);
    return ` id="${anchor}"`;
  };

  let rawHtml = false;
  for (const raw of lines) {
    const line = raw.trimEnd();

    // Raw HTML block (diagrams): everything between ':::html' and ':::' is passed through unchanged.
    if (line === ':::html') { closeLists(); closeCallout(); closeTable(); rawHtml = true; continue; }
    if (rawHtml) {
      if (line === ':::') rawHtml = false; else out.push(raw);
      continue;
    }

    if (line.startsWith('|')) {
      closeLists(); closeCallout();
      if (/^\|[\s:|-]+\|?$/.test(line)) continue; // separator row
      (tableRows ??= []).push(tableRow(line));
      continue;
    }
    closeTable();

    if (line === '---') { closeLists(); closeCallout(); continue; }

    if (line.startsWith('> [!')) {
      closeLists(); closeCallout();
      const m = line.match(/^> \[!([A-ZÄÖÜ]+)\]/);
      const type = m ? m[1] : 'HINWEIS';
      inCallout = true;
      out.push(`<div class="callout callout-${type.toLowerCase()}"><div class="callout-title">${CALLOUT_LABELS[type] ?? type}</div>`);
      continue;
    }
    if (inCallout && line.startsWith('>')) {
      const text = line.replace(/^>\s?/, '');
      if (text) out.push(`<p>${inlineFormat(text)}</p>`);
      continue;
    }
    closeCallout();

    if (line.startsWith('## ')) {
      closeLists();
      const { title, anchor } = splitAnchor(line.slice(3));
      const id = `ch-${toc.filter((t) => t.level === 2).length + 1}`;
      toc.push({ id, title, level: 2 });
      out.push(`<h2 id="${id}" class="chapter"><span${idAttr(anchor)}>${inlineFormat(title)}</span></h2>`);
      continue;
    }
    if (line.startsWith('### ')) {
      closeLists();
      const { title, anchor } = splitAnchor(line.slice(4));
      const id = anchor ?? `s-${toc.length + 1}`;
      toc.push({ id, title, level: 3 });
      if (anchor) anchors.push(anchor);
      out.push(`<h3 id="${id}">${inlineFormat(title)}</h3>`);
      continue;
    }
    if (/^- /.test(line)) {
      if (inOl) { out.push('</ol>'); inOl = false; }
      if (!inUl) { out.push('<ul>'); inUl = true; }
      out.push(`<li>${inlineFormat(line.slice(2))}</li>`);
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (!inOl) { out.push('<ol>'); inOl = true; }
      out.push(`<li>${inlineFormat(line.replace(/^\d+\.\s+/, ''))}</li>`);
      continue;
    }
    if (line.trim() === '') { closeLists(); continue; }

    closeLists();
    const img = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (img) {
      figure += 1;
      const src = 'file:///' + path.resolve(mdDir, img[2]).replace(/\\/g, '/');
      out.push(`<figure><img src="${src}" alt="${escapeHtml(img[1])}"><figcaption>${isDe ? 'Abbildung' : 'Figure'} ${figure}: ${inlineFormat(img[1])}</figcaption></figure>`);
      continue;
    }
    out.push(`<p>${inlineFormat(line)}</p>`);
  }
  closeLists();
  closeTable();
  closeCallout();
  return { html: out.join('\n'), toc, anchors };
}

function buildHtml(mdPath, logoSvg, requiredAnchors) {
  const md = fs.readFileSync(mdPath, 'utf8');
  const { meta, body } = parseMarkdown(md);
  const isDe = meta.lang === 'de';
  const { html, toc, anchors } = renderBody(body, { mdDir: path.dirname(mdPath), isDe });

  const missing = requiredAnchors.filter((a) => !anchors.includes(a));
  const duplicates = anchors.filter((a, i) => anchors.indexOf(a) !== i);
  if (missing.length || duplicates.length) {
    console.error(`${path.relative(root, mdPath)}: missing anchors [${missing.join(', ')}], duplicate anchors [${duplicates.join(', ')}]`);
    process.exit(1);
  }

  const tocHtml = toc
    .map((t) => `<a href="#${t.id}" class="toc-item toc-l${t.level}">${escapeHtml(t.title)}</a>`)
    .join('\n');

  // Chromium writes a named destination into the PDF only for ids that an internal link points to.
  // These invisible links make every anchor id a named destination (#nameddest=<id>).
  const destLinks = anchors.map((a) => `<a href="#${a}" class="dest-link">.</a>`).join('');

  return `<!doctype html>
<html lang="${meta.lang || 'de'}">
<head>
<meta charset="utf-8">
<title>${escapeHtml(meta.title || 'Plex Auto Remover')} – ${escapeHtml(meta.subtitle || '')}</title>
<style>
  @page { size: A4; margin: 22mm 18mm 20mm 18mm; }
  @page :first { margin: 0; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Inter, system-ui, sans-serif; color: #0f172a; margin: 0; font-size: 10.5pt; line-height: 1.55; }
  .cover {
    position: relative; width: 210mm; height: 297mm; background: linear-gradient(155deg, #0b0f17 0%, #111827 65%, #1e293b 100%);
    color: #f8fafc; padding: 26mm 22mm; display: flex; flex-direction: column; justify-content: space-between;
    page-break-after: always;
  }
  .cover-top { display: flex; align-items: center; gap: 14px; }
  .cover-logo { width: 52px; height: 52px; }
  .cover-logo svg { width: 52px; height: 52px; display: block; }
  .cover-brand { font-size: 14pt; font-weight: 600; letter-spacing: -0.01em; }
  .cover-pill { display: inline-block; padding: 4px 12px; border-radius: 999px; background: rgba(245,158,11,0.16); color: #fbbf24; font-size: 9pt; font-weight: 600; margin-bottom: 14px; }
  .cover h1 { font-size: 34pt; font-weight: 700; margin: 0 0 10px 0; line-height: 1.1; }
  .cover-rule { width: 72px; height: 4px; background: linear-gradient(90deg, #f59e0b, #dc2626); border-radius: 2px; margin: 14px 0 18px 0; }
  .cover-tagline { font-size: 13pt; color: #cbd5e1; max-width: 140mm; margin: 0; }
  .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 28px; }
  .meta-card { background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 10px 12px; }
  .meta-label { font-size: 7.5pt; text-transform: uppercase; color: #94a3b8; letter-spacing: 0.05em; }
  .meta-val { font-size: 9.5pt; font-weight: 600; margin-top: 3px; color: #f8fafc; }
  .cover-footer { display: flex; justify-content: space-between; font-size: 9pt; color: #94a3b8; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 12px; }
  .dest-link { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: hidden; color: transparent; font-size: 1px; text-decoration: none; }
  .toc-page { page-break-after: always; }
  .toc-title { font-size: 18pt; font-weight: 700; margin: 0 0 16px 0; color: #0f172a; }
  .toc-item { display: block; color: #1e293b; text-decoration: none; }
  .toc-l2 { padding: 7px 0 3px; border-bottom: 1px solid #e2e8f0; font-weight: 600; margin-top: 4px; }
  .toc-l3 { padding: 1px 0 1px 18px; font-size: 9.2pt; color: #475569; }
  h2.chapter { page-break-before: always; font-size: 17pt; font-weight: 700; color: #0f172a; border-bottom: 2px solid #f59e0b; padding-bottom: 6px; margin: 0 0 14px 0; }
  h2.chapter:first-of-type { page-break-before: auto; }
  h3 { font-size: 12pt; font-weight: 600; color: #1e293b; margin: 18px 0 8px 0; page-break-after: avoid; }
  p { margin: 0 0 10px 0; }
  ul, ol { margin: 0 0 12px 0; padding-left: 20px; }
  li { margin-bottom: 5px; }
  a { color: #b45309; text-decoration: none; }
  code { font-family: Consolas, monospace; font-size: 9.2pt; background: #f1f5f9; padding: 1px 5px; border-radius: 4px; color: #b45309; }
  table { width: 100%; border-collapse: separate; border-spacing: 0; margin: 10px 0 16px 0; font-size: 9.5pt; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  th { background: #111827; color: #f8fafc; text-align: left; padding: 7px 10px; font-weight: 600; }
  td { padding: 6px 10px; vertical-align: top; border-top: 1px solid #e2e8f0; }
  td.nw { white-space: nowrap; }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  figure { margin: 14px 0; text-align: center; page-break-inside: avoid; }
  figure img { max-width: 100%; border: 1px solid #e2e8f0; border-radius: 6px; }
  figcaption { font-size: 9pt; color: #475569; margin-top: 6px; }
  .diagram { display: flex; flex-wrap: wrap; gap: 10px; align-items: stretch; justify-content: center; margin: 14px 0; page-break-inside: avoid; }
  .dbox { flex: 1 1 140px; border: 1.5px solid #f59e0b; border-radius: 8px; background: #fffbeb; padding: 8px 10px; font-size: 9pt; text-align: center; }
  .dbox b { display: block; color: #92400e; margin-bottom: 2px; }
  .dbox.dark { background: #111827; border-color: #111827; color: #e2e8f0; }
  .dbox.dark b { color: #fbbf24; }
  .dbox.blue { background: #eff6ff; border-color: #2563eb; }
  .dbox.blue b { color: #1e40af; }
  .darrow { align-self: center; font-size: 14pt; color: #94a3b8; }
  .callout { margin: 14px 0; padding: 12px 14px; border-radius: 8px; border-left: 4px solid #f59e0b; background: #fffbeb; page-break-inside: avoid; }
  .callout p:last-child { margin-bottom: 0; }
  .callout-title { font-size: 8.5pt; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 4px; color: #92400e; }
  .callout-warnung, .callout-warning { border-left-color: #dc2626; background: #fef2f2; }
  .callout-warnung .callout-title, .callout-warning .callout-title { color: #991b1b; }
  .callout-tipp, .callout-tip { border-left-color: #16a34a; background: #f0fdf4; }
  .callout-tipp .callout-title, .callout-tip .callout-title { color: #166534; }
  .callout-hinweis, .callout-note { border-left-color: #2563eb; background: #eff6ff; }
  .callout-hinweis .callout-title, .callout-note .callout-title { color: #1e40af; }
</style>
</head>
<body>
  <section class="cover">
    <div class="cover-top">
      <div class="cover-logo">${logoSvg}</div>
      <div class="cover-brand">${escapeHtml(meta.title || 'Plex Auto Remover')}</div>
    </div>
    <div>
      <div class="cover-pill">${escapeHtml(meta.subtitle || '')}</div>
      <h1>${escapeHtml(meta.title || 'Plex Auto Remover')}</h1>
      <div class="cover-rule"></div>
      <p class="cover-tagline">${escapeHtml(meta.tagline || '')}</p>
      <div class="meta-grid">
        <div class="meta-card"><div class="meta-label">Version</div><div class="meta-val">${escapeHtml(meta.version || '')}</div></div>
        <div class="meta-card"><div class="meta-label">${isDe ? 'Datum' : 'Date'}</div><div class="meta-val">${escapeHtml(meta.date || '')}</div></div>
        <div class="meta-card"><div class="meta-label">Status</div><div class="meta-val">${escapeHtml(meta.status || '')}</div></div>
        <div class="meta-card"><div class="meta-label">${isDe ? 'Freigabe' : 'Access'}</div><div class="meta-val">${escapeHtml(meta.classification || '')}</div></div>
      </div>
    </div>
    <div class="cover-footer">
      <span>${escapeHtml(meta.copyright || '')}</span>
      <span>${isDe ? 'Mit ♥ gemacht' : 'Made with ♥'}</span>
    </div>
    ${destLinks}
  </section>

  <section class="toc-page">
    <h2 class="toc-title">${isDe ? 'Inhaltsverzeichnis' : 'Table of Contents'}</h2>
    ${tocHtml}
  </section>

  <main>${html}</main>
</body>
</html>`;
}

const logoSvg = fs.readFileSync(path.join(root, 'branding', 'logo.svg'), 'utf8');
const anchorFile = path.join(root, 'docs', 'handbuch', 'anchors.json');
const requiredAnchors = JSON.parse(fs.readFileSync(anchorFile, 'utf8')).anchors;
const argv = process.argv.slice(2);
const extraJobs = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--extra' && argv[i + 1]) {
    const [md, pdf] = argv[++i].split('=');
    extraJobs.push({ md: path.resolve(root, md), pdf: path.resolve(root, pdf), extra: true });
  }
}
const jobs = [
  { md: path.join(root, 'docs', 'handbuch', 'de', 'HANDBUCH.md'), pdf: path.join(root, 'docs', 'handbuch', 'Plex-Auto-Remover-Handbuch.pdf') },
  { md: path.join(root, 'docs', 'handbuch', 'en', 'HANDBOOK.md'), pdf: path.join(root, 'docs', 'handbuch', 'Plex-Auto-Remover-Handbook.pdf') },
];

for (const job of [...(argv.includes('--only-extra') ? [] : jobs), ...extraJobs]) {
  const tmpHtml = job.pdf.replace(/\.pdf$/i, '.tmp.html');
  fs.writeFileSync(tmpHtml, buildHtml(job.md, logoSvg, job.extra ? [] : requiredAnchors), 'utf8');
  execFileSync(edge, ['--headless', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${job.pdf}`, `file:///${tmpHtml.replace(/\\/g, '/')}`]);
  fs.unlinkSync(tmpHtml);
  console.log(`Generated: ${path.relative(root, job.pdf)}`);
}
