import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  buildEmbeddedFontCss,
  getPalette,
  LANGUAGE_COLORS,
  PIXEL_FONT_5X7,
  renderIconSvg,
} from './assets.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data.json');
const CARDS_DIR = path.join(__dirname, 'cards');
const README_PATH = path.join(ROOT_DIR, 'README.md');

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function shortHash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(7, '0').slice(0, 7);
}

function wrapText(text, maxChars, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines) {
    const joined = lines.join(' ');
    if (joined.length < String(text || '').trim().length) {
      lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
    }
  }
  return lines;
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function formatDateShort(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function formatDateCompact(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

async function wrapSvg({ width, height, usedText, extraCss = '', body }) {
  const fontCss = await buildEmbeddedFontCss(usedText);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`,
    `<style>`,
    fontCss,
    `text{font-family:'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;}`,
    extraCss,
    `@media (prefers-reduced-motion: reduce){`,
    `.anim,.px,.tile,.bar,.row,.sweep,.line-draw{animation:none !important;opacity:1 !important;transform:none !important;stroke-dashoffset:0 !important;}`,
    `.sweep{opacity:0 !important;}`,
    `}`,
    `</style>`,
    body,
    `</svg>`,
  ].join('');
}

function renderCardFrame(width, height, p, commandText = '', badgeText = '') {
  const parts = [
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="14" fill="${p.cardBg}" stroke="${p.cardBorder}"/>`,
  ];

  if (width >= 400) {
    parts.push(
      `<rect x="10" y="10" width="4" height="4" rx="1" fill="${p.accent}" opacity="0.45"/>`,
      `<rect x="${width - 14}" y="10" width="4" height="4" rx="1" fill="${p.accent}" opacity="0.45"/>`,
      `<rect x="10" y="${height - 14}" width="4" height="4" rx="1" fill="${p.accent}" opacity="0.45"/>`,
      `<rect x="${width - 14}" y="${height - 14}" width="4" height="4" rx="1" fill="${p.accent}" opacity="0.45"/>`,
    );
  }

  if (commandText) {
    parts.push(
      `<rect x="28" y="25" width="9" height="9" rx="2" fill="${p.accent}"/>`,
      `<text x="45" y="34" font-size="13.5" font-weight="700" fill="${p.text}">${esc(commandText)}</text>`,
    );
  }

  if (badgeText) {
    const bw = Math.max(84, badgeText.length * 7.8 + 20);
    const bx = width - 28 - bw;
    parts.push(
      `<rect x="${bx}" y="18" width="${bw}" height="24" rx="6" fill="${p.surface}" stroke="${p.surfaceBorder}"/>`,
      `<text x="${bx + bw / 2}" y="33.5" text-anchor="middle" font-size="11" font-weight="700" fill="${p.accentBright}">${esc(badgeText)}</text>`,
    );
  }

  return parts.join('');
}

/**
 * Sample portrait photo into a 40x40 grayscale grid + background mask so both
 * Light and Dark Amber themes render a crisp, recognizable positive face.
 */
async function loadPortraitGrid(photoPath) {
  const size = 40;
  try {
    const absPath = path.isAbsolute(photoPath) ? photoPath : path.join(ROOT_DIR, photoPath);
    const meta = await sharp(absPath).metadata();
    const minDim = Math.min(meta.width || 400, meta.height || 400);
    const cropSize = Math.round(minDim * 0.86);
    const left = Math.max(0, Math.round(((meta.width || minDim) - cropSize) / 2));
    const top = Math.max(0, Math.round((meta.height || minDim) * 0.05));

    const raw = await sharp(absPath)
      .extract({
        left,
        top,
        width: Math.min(cropSize, (meta.width || cropSize) - left),
        height: Math.min(cropSize, (meta.height || cropSize) - top),
      })
      .resize(size, size, { kernel: sharp.kernel.lanczos3 })
      .grayscale()
      .normalize()
      .raw()
      .toBuffer();

    // Flood-fill uniform studio background from top & upper-side borders
    const bgLum = (raw[0] + raw[size - 1]) / 2;
    const isBg = new Uint8Array(size * size);
    const queue = [];
    const seeds = [0, 1, size - 1, size - 2, size];
    for (let r = 0; r < size; r += 1) {
      seeds.push(r * size, r * size + (size - 1));
    }
    for (const s of seeds) {
      if (!isBg[s] && raw[s] >= bgLum - 30) {
        isBg[s] = 1;
        queue.push(s);
      }
    }

    let head = 0;
    while (head < queue.length) {
      const idx = queue[head++];
      const x = idx % size;
      const y = Math.floor(idx / size);
      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x < size - 1 ? idx + 1 : -1,
        y > 0 ? idx - size : -1,
        y < size - 1 ? idx + size : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && !isBg[n] && raw[n] >= bgLum - 28 && Math.abs(raw[n] - raw[idx]) <= 20) {
          isBg[n] = 1;
          queue.push(n);
        }
      }
    }

    return { size, raw, isBg };
  } catch {
    return null;
  }
}

function mapPortraitShade(lum, isBackground, mode) {
  if (mode === 'light') {
    if (isBackground) return 0;
    // Darker features -> deeper amber/espresso shades on light paper
    if (lum < 48) return 6;
    if (lum < 92) return 5;
    if (lum < 138) return 4;
    if (lum < 176) return 3;
    if (lum < 210) return 2;
    return 1;
  }

  // Dark mode: non-negative glowing amber hologram against dark obsidian background
  if (isBackground) return 0;
  if (lum < 48) return 1; // deepest features (pupils/shadows) stay crisp dark
  if (lum < 88) return 2; // hair & brows in warm bronze, distinct from bg shade 0
  if (lum < 135) return 3;
  if (lum < 176) return 4;
  if (lum < 212) return 5;
  return 6; // bright skin highlights glow gold
}

function buildPixelTextMask(text) {
  const upper = String(text || 'PROFILE').toUpperCase();
  const rows = Array.from({ length: 7 }, () => []);
  for (let i = 0; i < upper.length; i += 1) {
    const glyph = PIXEL_FONT_5X7[upper[i]] || PIXEL_FONT_5X7[' '];
    for (let r = 0; r < 7; r += 1) {
      for (const ch of glyph[r]) {
        rows[r].push(ch === '1' ? 1 : 0);
      }
      if (i < upper.length - 1) rows[r].push(0);
    }
  }
  return rows;
}

async function renderHeaderCard(config, portrait, mode) {
  const width = 1280;
  const height = 408;
  const p = getPalette(config.theme, mode);
  const { pixelName, fullName, role, highlights, location } = config.header;

  const extraCss = `
    @keyframes pxPop {
      0%, 2% { opacity: 0.14; transform: scale(0.72); }
      10%, 84% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0.14; transform: scale(0.72); }
    }
    @keyframes litReveal {
      0%, 4% { opacity: 0.16; }
      12%, 84% { opacity: 1; }
      92%, 100% { opacity: 0.16; }
    }
    @keyframes sweepGlow {
      0%, 15% { opacity: 0; }
      22% { opacity: 0.85; }
      32%, 100% { opacity: 0; }
    }
    .px { transform-box: fill-box; transform-origin: center; animation: pxPop 14s cubic-bezier(0.22,1,0.36,1) both infinite; }
    .lit { animation: litReveal 14s ease-out both infinite; }
    .sweep { animation: sweepGlow 14s ease-in-out both infinite; }
  `;

  const parts = [renderCardFrame(width, height, p)];

  // Portrait frame (left)
  parts.push(
    `<rect x="34" y="34" width="338" height="340" rx="12" fill="${p.surface}" stroke="${p.surfaceBorder}"/>`,
  );

  if (portrait) {
    const { size, raw, isBg } = portrait;
    const cell = 7;
    const step = 8;
    const ox = 44;
    const oy = 44;
    const center = (size - 1) / 2;

    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const idx = y * size + x;
        const shadeIdx = mapPortraitShade(raw[idx], isBg[idx] === 1, mode);
        if (shadeIdx === 0 && mode === 'light') {
          parts.push(
            `<rect x="${ox + x * step}" y="${oy + y * step}" width="${cell}" height="${cell}" rx="1.8" fill="${p.shades[0]}" opacity="0.55"/>`,
          );
          continue;
        }
        const dist = Math.hypot(x - center, y - center) / (size * 0.72);
        const delay = (dist * 1.35 + ((x + y) % 5) * 0.03).toFixed(2);
        parts.push(
          `<rect class="px" style="animation-delay:${delay}s" x="${ox + x * step}" y="${oy + y * step}" width="${cell}" height="${cell}" rx="1.8" fill="${p.shades[shadeIdx]}"/>`,
        );
      }
    }
  }

  // Right top terminal chrome bar
  const rx0 = 404;
  parts.push(
    `<rect x="${rx0}" y="38" width="9" height="9" rx="2" fill="${p.shades[4]}"/>`,
    `<rect x="${rx0 + 14}" y="38" width="9" height="9" rx="2" fill="${p.shades[5]}"/>`,
    `<rect x="${rx0 + 28}" y="38" width="9" height="9" rx="2" fill="${p.shades[6]}"/>`,
    `<text x="${rx0 + 48}" y="46.5" font-size="12.5" font-weight="700" fill="${p.textSecondary}">~/${esc(config.username)}  //  README.md</text>`,
    `<rect x="1126" y="31" width="118" height="22" rx="6" fill="${p.surface}" stroke="${p.surfaceBorder}"/>`,
    `<text x="1185" y="45.5" text-anchor="middle" font-size="10.5" font-weight="700" fill="${p.accentBright}">AMBER // CRT</text>`,
  );

  // Pixel-art name grid (auto-fitted cleanly inside fixed 840x200 banner box)
  const letterRows = buildPixelTextMask(pixelName);
  const letterCols = letterRows[0].length;
  const boxX = rx0 - 8;
  const boxY = 68;
  const boxW = 848;
  const boxH = 200;
  const innerPad = 10;

  const padX = 2;
  const gridCols = Math.max(47, letterCols + padX * 2);
  const step = Math.min(17.5, (boxW - innerPad * 2) / gridCols);
  const cell = Number((step * 0.77).toFixed(2));
  const rxDot = Number(Math.max(1.8, cell * 0.22).toFixed(2));
  const gridRows = Math.max(11, Math.floor((boxH - innerPad * 2) / step));
  const padY = Math.floor((gridRows - 7) / 2);
  const offsetCol = Math.floor((gridCols - letterCols) / 2);

  const gridPixelW = (gridCols - 1) * step + cell;
  const gridPixelH = (gridRows - 1) * step + cell;
  const gx = boxX + (boxW - gridPixelW) / 2;
  const gy = boxY + (boxH - gridPixelH) / 2;

  parts.push(
    `<rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="10" fill="${p.surface}" stroke="${p.surfaceBorder}"/>`,
  );

  for (let r = 0; r < gridRows; r += 1) {
    for (let c = 0; c < gridCols; c += 1) {
      const lr = r - padY;
      const lc = c - offsetCol;
      const isLit = lr >= 0 && lr < 7 && lc >= 0 && lc < letterCols && letterRows[lr][lc] === 1;

      const px = (gx + c * step).toFixed(1);
      const py = (gy + r * step).toFixed(1);

      if (isLit) {
        const delay = (0.2 + (lc / Math.max(1, letterCols)) * 1.15 + lr * 0.03).toFixed(2);
        const sweepDelay = (1.8 + (lc + lr) * 0.045).toFixed(2);
        const litFill = mode === 'light' ? p.shades[5] : p.shades[6];
        const glowFill = mode === 'light' ? p.shades[6] : '#FFFBEB';
        parts.push(
          `<rect class="lit" style="animation-delay:${delay}s" x="${px}" y="${py}" width="${cell}" height="${cell}" rx="${rxDot}" fill="${litFill}"/>`,
          `<rect class="sweep" opacity="0" style="animation-delay:${sweepDelay}s" x="${px}" y="${py}" width="${cell}" height="${cell}" rx="${rxDot}" fill="${glowFill}"/>`,
        );
      } else {
        // Subtle deterministic background mosaic pattern
        const hash = (r * 31 + c * 17) % 11;
        const bgShade = hash === 0 ? p.shades[1] : p.shades[0];
        const bgOpacity = hash === 0 ? '0.65' : '0.45';
        parts.push(
          `<rect x="${px}" y="${py}" width="${cell}" height="${cell}" rx="${rxDot}" fill="${bgShade}" opacity="${bgOpacity}"/>`,
        );
      }
    }
  }

  // Name, Role & Highlights below pixel banner
  parts.push(
    `<rect x="${rx0}" y="286" width="194" height="26" rx="6" fill="${p.accentSoft}" stroke="${p.surfaceBorder}"/>`,
    `<text x="${rx0 + 97}" y="303" text-anchor="middle" font-size="13" font-weight="700" fill="${p.accentBright}">${esc(fullName)}</text>`,
    `<text x="${rx0 + 208}" y="303" font-size="13.5" font-weight="700" fill="${p.text}">${esc(role)}</text>`,
    `<text x="${rx0}" y="335" font-size="12.5" fill="${p.textSecondary}">${esc(highlights)}</text>`,
    `<rect x="${rx0}" y="355" width="8" height="8" rx="2" fill="${p.accent}"/>`,
    `<text x="${rx0 + 16}" y="363" font-size="12.5" font-weight="700" fill="${p.textSecondary}">${esc(location)}   •   UTC+07:00   •   github.com/${esc(config.username)}</text>`,
  );

  const usedText = [
    config.username,
    'README.md AMBER CRT',
    fullName,
    role,
    highlights,
    location,
    'UTC+07:00 github.com/',
  ].join('');

  return wrapSvg({ width, height, usedText, extraCss, body: parts.join('') });
}

async function renderAboutCard(config, mode) {
  const width = 1280;
  const p = getPalette(config.theme, mode);
  const rows = config.about.slice(0, 6);
  const lineStartY = 78;
  const stepY = 40;
  const height = Math.max(248, 88 + rows.length * stepY);
  const lineEndY = lineStartY + (rows.length - 1) * stepY;
  const lineLen = Math.max(120, lineEndY - lineStartY + 10);

  const extraCss = `
    @keyframes lineDraw {
      0%, 2% { stroke-dashoffset: ${lineLen}; }
      15%, 84% { stroke-dashoffset: 0; }
      92%, 100% { stroke-dashoffset: ${lineLen}; }
    }
    @keyframes rowSlide {
      0%, 2% { opacity: 0.12; transform: translateX(-8px); }
      12%, 84% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0.12; transform: translateX(-8px); }
    }
    .line-draw { stroke-dasharray: ${lineLen}; animation: lineDraw 14s ease-out infinite both; }
    .row { animation: rowSlide 14s cubic-bezier(0.22,1,0.36,1) infinite both; }
  `;

  const parts = [renderCardFrame(width, height, p, '$ git log --graph --oneline', 'main')];

  parts.push(
    `<line class="line-draw" x1="42" y1="${lineStartY}" x2="42" y2="${lineEndY}" stroke="${p.accent}" stroke-width="2.5" stroke-linecap="round"/>`,
  );

  const textParts = ['$ git log --graph --oneline main'];

  rows.forEach((item, i) => {
    const y = lineStartY + i * stepY;
    const delay = (0.18 + i * 0.22).toFixed(2);
    const hash = shortHash(`${item.tag}:${item.message}:${i}`);
    const dotColor = p.commitTones[item.tone] || p.accent;
    const tagText = item.tag;
    const tagW = Math.max(58, tagText.length * 8 + 16);

    textParts.push(hash, tagText, item.message, item.date);

    parts.push(
      `<g class="row" style="animation-delay:${delay}s">`,
      `<rect x="36" y="${y - 6}" width="12" height="12" rx="3" fill="${dotColor}" stroke="${p.cardBg}" stroke-width="2"/>`,
      `<text x="64" y="${y + 4}" font-size="13" font-weight="700" fill="${p.accentBright}">${hash}</text>`,
      `<rect x="132" y="${y - 12}" width="${tagW}" height="22" rx="5" fill="${p.surface}" stroke="${p.surfaceBorder}"/>`,
      `<text x="${132 + tagW / 2}" y="${y + 3}" text-anchor="middle" font-size="11.5" font-weight="700" fill="${dotColor}">${esc(tagText)}</text>`,
      `<text x="${146 + tagW}" y="${y + 4}" font-size="13.5" fill="${p.text}">${esc(item.message)}</text>`,
      `<text x="1244" y="${y + 4}" text-anchor="end" font-size="12" fill="${p.textSecondary}">${esc(item.date)}</text>`,
      `</g>`,
    );
  });

  return wrapSvg({
    width,
    height,
    usedText: textParts.join(' '),
    extraCss,
    body: parts.join(''),
  });
}

async function renderStackCard(config, mode) {
  const width = 1280;
  const height = 278;
  const p = getPalette(config.theme, mode);
  const tools = config.stack.slice(0, 16);

  const extraCss = `
    @keyframes tileFlip {
      0%, 2% { opacity: 0.14; transform: scaleY(0.45); }
      12%, 84% { opacity: 1; transform: scaleY(1); }
      92%, 100% { opacity: 0.14; transform: scaleY(0.45); }
    }
    .tile { transform-box: fill-box; transform-origin: center; animation: tileFlip 14s cubic-bezier(0.22,1,0.36,1) infinite both; }
  `;

  const parts = [renderCardFrame(width, height, p, '$ ls stack/', `${tools.length} tools`)];
  const cols = 8;
  const startX = 28;
  const startY = 64;
  const gap = 14;
  const tileW = 140;
  const tileH = 88;
  const textParts = [`$ ls stack/ ${tools.length} tools`];

  tools.forEach((tool, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = startX + col * (tileW + gap);
    const y = startY + row * (tileH + gap);
    const delay = (0.1 + idx * 0.08).toFixed(2);
    const iconColor = row === 0 ? p.accentBright : p.text;

    textParts.push(tool.name);

    parts.push(
      `<g class="tile" style="animation-delay:${delay}s">`,
      `<rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="10" fill="${p.surface}" stroke="${p.surfaceBorder}"/>`,
      renderIconSvg(tool.icon, x + tileW / 2 - 14, y + 16, 28, iconColor),
      `<text x="${x + tileW / 2}" y="${y + 68}" text-anchor="middle" font-size="12" font-weight="700" fill="${p.text}">${esc(tool.name)}</text>`,
      `</g>`,
    );
  });

  return wrapSvg({
    width,
    height,
    usedText: textParts.join(' '),
    extraCss,
    body: parts.join(''),
  });
}

async function renderStatsCard(config, data, mode) {
  const width = 628;
  const height = 288;
  const p = getPalette(config.theme, mode);
  const badge = data.isSample ? 'sample data' : 'live metrics';

  const metrics = [
    { label: 'commits', value: data.profile.commits ?? 0 },
    { label: 'PRs', value: data.profile.prs ?? 0 },
    { label: 'issues', value: data.profile.issues ?? 0 },
    { label: 'stars', value: data.profile.stars ?? 0 },
    { label: 'repos', value: data.profile.repos ?? 0 },
  ];

  const extraCss = `
    @keyframes dropBlock {
      0%, 2% { opacity: 0.12; transform: translateY(-10px); }
      12%, 84% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0.12; transform: translateY(-10px); }
    }
    .bar { animation: dropBlock 14s cubic-bezier(0.22,1,0.36,1) infinite both; }
  `;

  const parts = [renderCardFrame(width, height, p, '$ git stats', badge)];
  const maxRows = 8;
  const cell = 14;
  const step = 17;
  const baseBottomY = 236;
  const colCenters = [88, 198, 308, 418, 528];
  const textParts = [`$ git stats ${badge}`];

  metrics.forEach((m, colIdx) => {
    const cx = colCenters[colIdx];
    const activeRows = m.value <= 0 ? 0 : Math.min(maxRows, Math.max(1, Math.round(Math.log10(m.value + 1) * 2.75)));
    textParts.push(String(m.value), m.label);

    // Subtle background column guide blocks (empty placeholders)
    for (let r = 0; r < maxRows; r += 1) {
      const y = baseBottomY - (r + 1) * step;
      for (let sub = 0; sub < 2; sub += 1) {
        const x = cx - 16 + sub * 17;
        parts.push(
          `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${p.emptySquare}" opacity="0.45"/>`,
        );
      }
    }

    // Active filled blocks bottom-to-top
    for (let r = 0; r < activeRows; r += 1) {
      const y = baseBottomY - (r + 1) * step;
      const shadeIdx = Math.min(6, 2 + Math.floor((r / Math.max(1, maxRows - 1)) * 4));
      for (let sub = 0; sub < 2; sub += 1) {
        const x = cx - 16 + sub * 17;
        const delay = (0.12 + colIdx * 0.14 + r * 0.08 + sub * 0.03).toFixed(2);
        parts.push(
          `<rect class="bar" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" fill="${p.shades[shadeIdx]}"/>`,
        );
      }
    }

    // Value label directly above active blocks
    const numY = baseBottomY - activeRows * step - 10;
    parts.push(
      `<text class="anim" style="animation:dropBlock 14s ease ${(0.25 + colIdx * 0.12).toFixed(2)}s infinite both" x="${cx}" y="${numY}" text-anchor="middle" font-size="14" font-weight="700" fill="${p.text}">${esc(m.value.toLocaleString('en-US'))}</text>`,
      `<text x="${cx}" y="260" text-anchor="middle" font-size="12" fill="${p.textSecondary}">${esc(m.label)}</text>`,
    );
  });

  return wrapSvg({
    width,
    height,
    usedText: textParts.join(' '),
    extraCss,
    body: parts.join(''),
  });
}

async function renderLanguagesCard(config, data, mode) {
  const width = 628;
  const height = 288;
  const p = getPalette(config.theme, mode);
  const entries = Object.entries(data.languages || {}).filter(([, v]) => v > 0);
  const totalBytes = entries.reduce((acc, [, v]) => acc + v, 0) || 1;

  // Group top 5 languages + Other
  const top = entries.slice(0, 5).map(([name, bytes]) => ({ name, bytes }));
  const restBytes = entries.slice(5).reduce((acc, [, v]) => acc + v, 0);
  if (restBytes > 0) top.push({ name: 'Other', bytes: restBytes });

  // Largest-remainder rounding to exactly 100 cells
  const rawCells = top.map((l) => {
    const exact = (l.bytes / totalBytes) * 100;
    return {
      ...l,
      pct: (l.bytes / totalBytes) * 100,
      cells: Math.floor(exact),
      rem: exact - Math.floor(exact),
    };
  });
  let sumCells = rawCells.reduce((acc, l) => acc + l.cells, 0);
  const sortedRem = [...rawCells].sort((a, b) => b.rem - a.rem);
  for (let i = 0; sumCells < 100 && sortedRem.length > 0; i = (i + 1) % sortedRem.length) {
    sortedRem[i].cells += 1;
    sumCells += 1;
  }

  // Guarantee at least 1 cell for every legend entry
  for (const lang of rawCells) {
    if (lang.cells === 0) {
      const donor = rawCells.reduce((best, cur) => (cur.cells > best.cells ? cur : best), rawCells[0]);
      if (donor && donor.cells > 1) {
        donor.cells -= 1;
        lang.cells += 1;
      }
    }
  }

  // Ensure every present item has at least 1 cell if total allows
  const cellColors = [];
  rawCells.forEach((lang, idx) => {
    const color = p.langShades[idx % p.langShades.length];
    lang.color = color;
    for (let k = 0; k < lang.cells; k += 1) {
      cellColors.push(color);
    }
  });
  while (cellColors.length < 100) cellColors.push(p.emptySquare);

  const extraCss = `
    @keyframes cellIn {
      0%, 2% { opacity: 0.14; }
      10%, 84% { opacity: 1; }
      92%, 100% { opacity: 0.14; }
    }
    .cell { animation: cellIn 14s ease-out infinite both; }
  `;

  const parts = [renderCardFrame(width, height, p, '$ cloc --languages', '100% = 10x10')];
  const gx = 34;
  const gy = 68;
  const cell = 15;
  const step = 18.5;

  for (let i = 0; i < 100; i += 1) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const delay = (0.08 + i * 0.015).toFixed(2);
    parts.push(
      `<rect class="cell" style="animation-delay:${delay}s" x="${(gx + c * step).toFixed(1)}" y="${(gy + r * step).toFixed(1)}" width="${cell}" height="${cell}" rx="3" fill="${cellColors[i]}"/>`,
    );
  }

  const lx = 248;
  const textParts = ['$ cloc --languages 100% = 10x10'];
  rawCells.forEach((lang, idx) => {
    const ry = 76 + idx * 31;
    const pctText = `${lang.pct.toFixed(1)}%`;
    const sizeText = formatBytes(lang.bytes);
    textParts.push(lang.name, pctText, sizeText);

    parts.push(
      `<rect x="${lx}" y="${ry}" width="12" height="12" rx="3" fill="${lang.color}"/>`,
      `<text x="${lx + 22}" y="${ry + 10.5}" font-size="13" font-weight="700" fill="${p.text}">${esc(lang.name)}</text>`,
      `<text x="515" y="${ry + 10.5}" text-anchor="end" font-size="12" fill="${p.textSecondary}">${esc(sizeText)}</text>`,
      `<text x="594" y="${ry + 10.5}" text-anchor="end" font-size="13" font-weight="700" fill="${p.accentBright}">${esc(pctText)}</text>`,
    );
  });

  return wrapSvg({
    width,
    height,
    usedText: textParts.join(' '),
    extraCss,
    body: parts.join(''),
  });
}

async function renderStreakCard(config, data, mode) {
  const width = 1280;
  const height = 276;
  const p = getPalette(config.theme, mode);
  const days = data.calendar || [];
  const streak = data.streak || {};
  const longestSet = new Set(streak.longestStreakDates || []);

  const extraCss = `
    @keyframes dayLight {
      0%, 2% { opacity: 0.16; }
      10%, 84% { opacity: 1; }
      92%, 100% { opacity: 0.16; }
    }
    @keyframes streakGlow {
      0%, 6% { opacity: 0.25; }
      18%, 84% { opacity: 1; }
      92%, 100% { opacity: 0.25; }
    }
    .day { animation: dayLight 14s ease-out infinite both; }
    .streak-day { animation: streakGlow 14s ease-out infinite both; }
  `;

  const rangeLabel =
    streak.rangeStart && streak.rangeEnd
      ? `${formatDateCompact(streak.rangeStart)} - ${formatDateCompact(streak.rangeEnd)}`
      : 'past 12 months';

  const parts = [renderCardFrame(width, height, p, '$ git log --since="1 year ago"', rangeLabel)];
  const textParts = [`$ git log --since="1 year ago" ${rangeLabel} Less More outlined squares = longest streak`];

  // Build 53-week columns starting from first day aligned by weekday
  const gx = 54;
  const gy = 82;
  const cell = 12.5;
  const step = 16.5;

  // Weekday axis hints
  ['Mon', 'Wed', 'Fri'].forEach((wd, i) => {
    const wy = gy + (i * 2 + 1) * step + 10;
    textParts.push(wd);
    parts.push(`<text x="28" y="${wy.toFixed(1)}" font-size="10.5" fill="${p.textMuted}">${wd}</text>`);
  });

  if (days.length > 0) {
    const firstDate = new Date(`${days[0].date}T00:00:00Z`);
    const startDow = firstDate.getUTCDay(); // 0=Sun..6=Sat
    let lastMonth = -1;
    let lastLabelCol = -4;

    days.forEach((day, idx) => {
      const slot = startDow + idx;
      const col = Math.floor(slot / 7);
      const row = slot % 7;
      if (col >= 53) return;

      const d = new Date(`${day.date}T00:00:00Z`);
      const m = d.getUTCMonth();
      if (row === 0 && m !== lastMonth) {
        lastMonth = m;
        if (!(col === 0 && d.getUTCDate() > 20) && col - lastLabelCol >= 3) {
          lastLabelCol = col;
          const mLabel = d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
          textParts.push(mLabel);
          parts.push(
            `<text x="${(gx + col * step).toFixed(1)}" y="${gy - 10}" font-size="11" fill="${p.textSecondary}">${mLabel}</text>`,
          );
        }
      }

      const x = (gx + col * step).toFixed(1);
      const y = (gy + row * step).toFixed(1);
      const shadeIdx = day.level === 0 ? 0 : Math.min(6, day.level + 2);
      const isLongest = longestSet.has(day.date);

      if (isLongest) {
        const delay = (0.3 + col * 0.025 + row * 0.03).toFixed(2);
        parts.push(
          `<rect class="streak-day" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${p.shades[Math.max(4, shadeIdx)]}" stroke="${p.streakOutline}" stroke-width="1.6"/>`,
        );
      } else if (day.level > 0) {
        const delay = (0.08 + col * 0.022).toFixed(2);
        parts.push(
          `<rect class="day" style="animation-delay:${delay}s" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${p.shades[shadeIdx]}"/>`,
        );
      } else {
        parts.push(
          `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${p.shades[0]}"/>`,
        );
      }
    });
  }

  // Bottom heatmap legend
  const legY = 230;
  parts.push(
    `<text x="${gx}" y="${legY}" font-size="11" fill="${p.textSecondary}">Less</text>`,
  );
  [0, 2, 3, 5, 6].forEach((s, idx) => {
    parts.push(
      `<rect x="${gx + 34 + idx * 16}" y="${legY - 10}" width="12" height="12" rx="2.5" fill="${p.shades[s]}"/>`,
    );
  });
  parts.push(
    `<text x="${gx + 120}" y="${legY}" font-size="11" fill="${p.textSecondary}">More</text>`,
    `<rect x="${gx + 184}" y="${legY - 10}" width="12" height="12" rx="2.5" fill="${p.shades[5]}" stroke="${p.streakOutline}" stroke-width="1.5"/>`,
    `<text x="${gx + 204}" y="${legY}" font-size="11" fill="${p.textSecondary}">outlined squares = longest streak</text>`,
  );

  // Vertical divider + right-side stats
  const divX = 958;
  const rx = 986;
  parts.push(`<line x1="${divX}" y1="62" x2="${divX}" y2="246" stroke="${p.divider}" stroke-width="1.5"/>`);

  const totalRange =
    streak.rangeStart && streak.rangeEnd
      ? `${formatDateShort(streak.rangeStart)} - ${formatDateShort(streak.rangeEnd)}`
      : '';
  const currRange =
    streak.currentStreak > 0
      ? `${formatDateCompact(streak.currentStart)} - ${formatDateCompact(streak.currentEnd)}`
      : 'Ready for next commit';
  const longRange =
    streak.longestStreak > 0
      ? `${formatDateCompact(streak.longestStart)} - ${formatDateCompact(streak.longestEnd)}`
      : 'No streak recorded';

  const statBlocks = [
    {
      label: 'total contributions',
      val: (streak.totalContributions ?? 0).toLocaleString('en-US'),
      sub: totalRange,
      color: p.text,
    },
    {
      label: 'current streak',
      val: `${streak.currentStreak ?? 0} days`,
      sub: currRange,
      color: streak.currentStreak > 0 ? p.accentBright : p.text,
    },
    {
      label: 'longest streak',
      val: `${streak.longestStreak ?? 0} days`,
      sub: longRange,
      color: p.accentBright,
    },
  ];

  statBlocks.forEach((sb, idx) => {
    const sy = 76 + idx * 65;
    textParts.push(sb.label, sb.val, sb.sub);
    parts.push(
      `<text x="${rx}" y="${sy}" font-size="11" fill="${p.textSecondary}">${esc(sb.label)}</text>`,
      `<text x="${rx}" y="${sy + 23}" font-size="21" font-weight="700" fill="${sb.color}">${esc(sb.val)}</text>`,
      `<text x="${rx}" y="${sy + 39}" font-size="10.5" fill="${p.textMuted}">${esc(sb.sub)}</text>`,
    );
  });

  return wrapSvg({
    width,
    height,
    usedText: textParts.join(' '),
    extraCss,
    body: parts.join(''),
  });
}

async function renderProjectsHeaderCard(config, mode) {
  const width = 1280;
  const height = 62;
  const p = getPalette(config.theme, mode);
  const cmd = '$ ls projects/';
  const badge = `${config.projects.length} featured repos`;

  const parts = [renderCardFrame(width, height, p, cmd, badge)];
  return wrapSvg({
    width,
    height,
    usedText: `${cmd} ${badge}`,
    body: parts.join(''),
  });
}

async function renderProjectCard(config, project, data, idx, mode) {
  const width = 628;
  const height = 184;
  const p = getPalette(config.theme, mode);
  const liveRepo = data.repos?.[project.repo] || {};
  const langName = liveRepo.language || project.language || 'JavaScript';
  const langColor = LANGUAGE_COLORS[langName] || p.accent;
  const hasLive = Boolean(liveRepo.homepage);
  const stars = liveRepo.stars || 0;
  const badge = hasLive ? 'LIVE DEMO' : stars > 0 ? `★ ${stars}` : 'PUBLIC';

  const descLines = wrapText(project.description, 56, 2);
  const tags = (project.tags || []).slice(0, 3);

  const extraCss = `
    @keyframes pulsePixel {
      0%, 10% { opacity: 0.35; }
      25%, 80% { opacity: 1; }
      92%, 100% { opacity: 0.35; }
    }
    .anim { animation: pulsePixel 14s ease-in-out infinite both; }
  `;

  const parts = [renderCardFrame(width, height, p)];
  const textParts = [project.name, badge, ...descLines, ...tags, langName];

  // Repo icon square + Title + Badge
  parts.push(
    `<rect x="26" y="24" width="12" height="12" rx="3" fill="${p.accent}"/>`,
    `<text x="48" y="34.5" font-size="15.5" font-weight="700" fill="${p.text}">${esc(project.name)}</text>`,
    `<rect x="514" y="18" width="88" height="22" rx="6" fill="${hasLive ? p.accentSoft : p.surface}" stroke="${p.surfaceBorder}"/>`,
    `<text x="558" y="32.5" text-anchor="middle" font-size="10.5" font-weight="700" fill="${hasLive ? p.accentBright : p.textSecondary}">${esc(badge)}</text>`,
  );

  // Description lines
  descLines.forEach((line, lIdx) => {
    parts.push(
      `<text x="26" y="${68 + lIdx * 21}" font-size="13" fill="${p.textSecondary}">${esc(line)}</text>`,
    );
  });

  // Tags row
  let tagX = 26;
  tags.forEach((tag) => {
    const tw = Math.max(58, tag.length * 7.6 + 18);
    parts.push(
      `<rect x="${tagX}" y="114" width="${tw}" height="22" rx="6" fill="${p.surface}" stroke="${p.surfaceBorder}"/>`,
      `<text x="${tagX + tw / 2}" y="128.5" text-anchor="middle" font-size="11" font-weight="700" fill="${p.accentBright}">${esc(tag)}</text>`,
    );
    tagX += tw + 8;
  });

  // Footer language dot + name + pixel bar
  parts.push(
    `<rect x="26" y="152" width="10" height="10" rx="2.5" fill="${langColor}"/>`,
    `<text x="44" y="161" font-size="12" font-weight="700" fill="${p.text}">${esc(langName)}</text>`,
  );

  for (let b = 0; b < 5; b += 1) {
    const delay = (0.2 + idx * 0.15 + b * 0.12).toFixed(2);
    parts.push(
      `<rect class="anim" style="animation-delay:${delay}s" x="${532 + b * 14}" y="152" width="10" height="10" rx="2.5" fill="${p.shades[2 + b]}"/>`,
    );
  }

  return wrapSvg({
    width,
    height,
    usedText: textParts.join(' '),
    extraCss,
    body: parts.join(''),
  });
}

async function renderLinkCard(config, link, idx, mode) {
  const width = 300;
  const height = 74;
  const p = getPalette(config.theme, mode);
  const parts = [renderCardFrame(width, height, p)];

  const extraCss = `
    @keyframes dotBlink {
      0%, 15% { opacity: 0.4; }
      30%, 82% { opacity: 1; }
      94%, 100% { opacity: 0.4; }
    }
    .anim { animation: dotBlink 14s ease-in-out infinite both; }
  `;

  parts.push(
    `<rect x="16" y="16" width="42" height="42" rx="10" fill="${p.surface}" stroke="${p.surfaceBorder}"/>`,
    renderIconSvg(link.icon, 26, 26, 22, p.accentBright),
    `<text x="72" y="34" font-size="14" font-weight="700" fill="${p.text}">${esc(link.label)}</text>`,
    `<text x="72" y="52" font-size="11" fill="${p.textSecondary}">${esc(link.sub || '')}</text>`,
    `<rect class="anim" style="animation-delay:${(0.15 + idx * 0.15).toFixed(2)}s" x="272" y="32" width="10" height="10" rx="2.5" fill="${p.accent}"/>`,
  );

  return wrapSvg({
    width,
    height,
    usedText: `${link.label} ${link.sub || ''}`,
    extraCss,
    body: parts.join(''),
  });
}

async function renderFooterCard(config, data, mode) {
  const width = 1280;
  const height = 114;
  const p = getPalette(config.theme, mode);
  const syncDate = data.fetchedAt ? data.fetchedAt.slice(0, 10) : '';

  const extraCss = `
    @keyframes barWave {
      0%, 4% { opacity: 0.14; }
      14%, 84% { opacity: 1; }
      92%, 100% { opacity: 0.14; }
    }
    .bar { animation: barWave 14s ease-out infinite both; }
  `;

  const parts = [renderCardFrame(width, height, p, '$ git push origin main', 'auto-updated daily')];
  const count = 60;
  const startX = 28;
  const step = 20.5;
  const cell = 15;

  for (let i = 0; i < count; i += 1) {
    const shadeIdx = Math.min(6, 1 + Math.floor((i / count) * 6));
    const delay = (0.1 + i * 0.024).toFixed(2);
    parts.push(
      `<rect x="${(startX + i * step).toFixed(1)}" y="54" width="${cell}" height="${cell}" rx="3" fill="${p.emptySquare}"/>`,
      `<rect class="bar" style="animation-delay:${delay}s" x="${(startX + i * step).toFixed(1)}" y="54" width="${cell}" height="${cell}" rx="3" fill="${p.shades[shadeIdx]}"/>`,
    );
  }

  const statusLeft = 'Everything up-to-date';
  const statusRight = `Theme: Amber Gold  •  Last sync: ${syncDate}`;
  parts.push(
    `<text x="28" y="94" font-size="12.5" font-weight="700" fill="${p.accentBright}">${statusLeft}</text>`,
    `<text x="1252" y="94" text-anchor="end" font-size="11.5" fill="${p.textSecondary}">${esc(statusRight)}</text>`,
  );

  return wrapSvg({
    width,
    height,
    usedText: `$ git push origin main auto-updated daily ${statusLeft} ${statusRight}`,
    extraCss,
    body: parts.join(''),
  });
}

function pictureTag(name, alt, widthAttr) {
  return (
    `<picture>` +
    `<source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg">` +
    `<source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg">` +
    `<img alt="${esc(alt)}" src="profile/cards/${name}-dark.svg" width="${widthAttr}">` +
    `</picture>`
  );
}

function buildReadme(config) {
  const shown = config.projects.slice(0, 8);
  const projPairs = [];
  for (let i = 0; i < shown.length; i += 2) {
    projPairs.push([i, i + 1]);
  }

  const lines = [
    `<p align="center">${pictureTag('header', `${config.header.fullName} — GitHub Profile Banner`, '100%')}</p>`,
    `<p align="center">${pictureTag('about', 'About me git log timeline', '100%')}</p>`,
    `<p align="center">${pictureTag('stack', 'Technical stack and tools', '100%')}</p>`,
    `<p align="center">${pictureTag('stats', 'GitHub statistics', '49%')} ${pictureTag('languages', 'Language breakdown', '49%')}</p>`,
    `<p align="center">${pictureTag('streak', '1-year contribution heatmap and streak stats', '100%')}</p>`,
    `<p align="center">${pictureTag('projects-header', 'Featured projects header', '100%')}</p>`,
  ];

  for (const [a, b] of projPairs) {
    const pA = shown[a];
    const pB = shown[b];
    if (pA && pB) {
      lines.push(
        `<p align="center"><a href="${esc(pA.url)}">${pictureTag(`project-${a}`, `${pA.name} — ${pA.description}`, '49%')}</a> <a href="${esc(pB.url)}">${pictureTag(`project-${b}`, `${pB.name} — ${pB.description}`, '49%')}</a></p>`,
      );
    } else if (pA) {
      lines.push(
        `<p align="center"><a href="${esc(pA.url)}">${pictureTag(`project-${a}`, `${pA.name} — ${pA.description}`, '49%')}</a></p>`,
      );
    }
  }

  const linksRow = config.links
    .slice(0, 4)
    .map((l, idx) => `<a href="${esc(l.url)}">${pictureTag(`link-${idx}`, `${l.label} (${l.sub || l.url})`, '23%')}</a>`)
    .join(' ');
  lines.push(`<p align="center">${linksRow}</p>`);
  lines.push(`<p align="center">${pictureTag('footer', 'Git push status footer', '100%')}</p>`);
  lines.push('');

  return lines.join('\n\n');
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const data = JSON.parse(await fs.readFile(DATA_PATH, 'utf8'));
  await fs.mkdir(CARDS_DIR, { recursive: true });

  const portrait = await loadPortraitGrid(config.header.photo);
  const modes = ['light', 'dark'];
  const written = [];

  for (const mode of modes) {
    const jobs = [
      ['header', renderHeaderCard(config, portrait, mode)],
      ['about', renderAboutCard(config, mode)],
      ['stack', renderStackCard(config, mode)],
      ['stats', renderStatsCard(config, data, mode)],
      ['languages', renderLanguagesCard(config, data, mode)],
      ['streak', renderStreakCard(config, data, mode)],
      ['projects-header', renderProjectsHeaderCard(config, mode)],
      ...config.projects.slice(0, 8).map((proj, i) => [`project-${i}`, renderProjectCard(config, proj, data, i, mode)]),
      ...config.links.slice(0, 4).map((link, i) => [`link-${i}`, renderLinkCard(config, link, i, mode)]),
      ['footer', renderFooterCard(config, data, mode)],
    ];

    for (const [name, promise] of jobs) {
      const svg = await promise;
      const filePath = path.join(CARDS_DIR, `${name}-${mode}.svg`);
      await fs.writeFile(filePath, svg, 'utf8');
      written.push(`${name}-${mode}.svg`);
    }
  }

  await fs.writeFile(README_PATH, buildReadme(config), 'utf8');
  console.log(`Rendered ${written.length} SVGs to profile/cards/ and updated README.md`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
