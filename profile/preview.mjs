import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CARDS_DIR = path.join(__dirname, 'cards');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const PORT = Number(process.env.PORT || 4173);

function renderCardsHtml(config, mode) {
  const img = (name, alt, width) =>
    `<img src="/profile/cards/${name}-${mode}.svg" alt="${alt}" style="width:${width};display:inline-block;vertical-align:top;">`;

  const row = (html) =>
    `<div style="text-align:center;margin-bottom:14px;line-height:0;font-size:0;">${html}</div>`;

  const projRows = [
    [0, 1],
    [2, 3],
  ]
    .map(([a, b]) => {
      const pA = config.projects[a];
      const pB = config.projects[b];
      return row(
        `<a href="${pA.url}" target="_blank" style="text-decoration:none;">${img(`project-${a}`, pA.name, '49%')}</a>` +
          `<span style="display:inline-block;width:2%;"></span>` +
          `<a href="${pB.url}" target="_blank" style="text-decoration:none;">${img(`project-${b}`, pB.name, '49%')}</a>`,
      );
    })
    .join('');

  const linkRow = row(
    config.links
      .slice(0, 4)
      .map(
        (l, idx) =>
          `<a href="${l.url}" target="_blank" style="text-decoration:none;">${img(`link-${idx}`, l.label, '23.8%')}</a>`,
      )
      .join('<span style="display:inline-block;width:1.6%;"></span>'),
  );

  return [
    row(img('header', 'Header', '100%')),
    row(img('about', 'About', '100%')),
    row(img('stack', 'Stack', '100%')),
    row(
      `${img('stats', 'Stats', '49%')}<span style="display:inline-block;width:2%;"></span>${img('languages', 'Languages', '49%')}`,
    ),
    row(img('streak', 'Streak', '100%')),
    row(img('projects-header', 'Projects header', '100%')),
    projRows,
    linkRow,
    row(img('footer', 'Footer', '100%')),
  ].join('');
}

async function buildHtml() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${config.header.fullName} — Profile README Preview</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
      background: #0b0e14;
      color: #e6edf3;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 24px;
      background: rgba(13, 17, 23, 0.94);
      border-bottom: 1px solid #30363d;
      backdrop-filter: blur(8px);
    }
    .topbar h1 {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
    }
    .tabs {
      display: flex;
      gap: 8px;
    }
    .tabs button {
      border: 1px solid #30363d;
      background: #161b22;
      color: #e6edf3;
      padding: 6px 14px;
      border-radius: 6px;
      cursor: pointer;
      font-size: 13px;
      font-weight: 600;
    }
    .tabs button.active {
      background: #d97706;
      border-color: #f59e0b;
      color: #110d06;
    }
    .stage {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 32px;
      padding: 28px 16px 48px;
    }
    .gh-frame {
      width: 100%;
      max-width: 928px;
      border-radius: 10px;
      padding: 16px;
      border: 1px solid;
    }
    .gh-frame.dark {
      background: #0d1117;
      border-color: #30363d;
      color: #e6edf3;
    }
    .gh-frame.light {
      background: #ffffff;
      border-color: #d0d7de;
      color: #1f2328;
    }
    .gh-label {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12px;
      margin-bottom: 12px;
      opacity: 0.75;
    }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div class="topbar">
    <h1>GitHub Profile README Preview (896px GitHub width) — @${config.username}</h1>
    <div class="tabs">
      <button id="btn-both" class="active" onclick="setMode('both')">Dark + Light</button>
      <button id="btn-dark" onclick="setMode('dark')">Dark Only</button>
      <button id="btn-light" onclick="setMode('light')">Light Only</button>
    </div>
  </div>
  <div class="stage">
    <section id="pane-dark" class="gh-frame dark">
      <div class="gh-label">${config.username} / README.md — dark mode</div>
      ${renderCardsHtml(config, 'dark')}
    </section>
    <section id="pane-light" class="gh-frame light">
      <div class="gh-label">${config.username} / README.md — light mode</div>
      ${renderCardsHtml(config, 'light')}
    </section>
  </div>
  <script>
    function setMode(m) {
      document.querySelectorAll('.tabs button').forEach(b => b.classList.remove('active'));
      document.getElementById('btn-' + m).classList.add('active');
      document.getElementById('pane-dark').classList.toggle('hidden', m === 'light');
      document.getElementById('pane-light').classList.toggle('hidden', m === 'dark');
    }
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/') {
      const html = await buildHtml();
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (urlPath.startsWith('/profile/cards/') && urlPath.endsWith('.svg')) {
      const file = path.basename(urlPath);
      const svg = await fs.readFile(path.join(CARDS_DIR, file), 'utf8');
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
      res.end(svg);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  } catch (err) {
    res.writeHead(500);
    res.end(String(err));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Profile README preview running at http://127.0.0.1:${PORT}/`);
});
