import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import subsetFont from 'subset-font';
import * as simpleIcons from 'simple-icons';

const require = createRequire(import.meta.url);
const FONTS_DIR = path.join(path.dirname(require.resolve('@fontsource/jetbrains-mono/package.json')), 'files');

const fontBufferCache = new Map();

async function getFontBuffer(filename) {
  if (!fontBufferCache.has(filename)) {
    const buf = await fs.readFile(path.join(FONTS_DIR, filename));
    fontBufferCache.set(filename, buf);
  }
  return fontBufferCache.get(filename);
}

/**
 * Subset JetBrains Mono (400 & 700) to only the characters used in the card
 * and return CSS @font-face rules with embedded base64 woff2 data URIs.
 */
export async function buildEmbeddedFontCss(usedText) {
  const uniqueChars = [...new Set((usedText || '') + ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:-_/>@#%&+*()[]')].join('');
  const hasExtendedLatin = /[^\x00-\xFF]/.test(uniqueChars);

  const weights = [400, 700];
  const rules = [];

  for (const weight of weights) {
    const latinBuf = await getFontBuffer(`jetbrains-mono-latin-${weight}-normal.woff2`);
    const latinSub = await subsetFont(latinBuf, uniqueChars, { targetFormat: 'woff2' });
    rules.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:${weight};src:url(data:font/woff2;base64,${latinSub.toString('base64')}) format('woff2');}`,
    );

    if (hasExtendedLatin) {
      const viBuf = await getFontBuffer(`jetbrains-mono-vietnamese-${weight}-normal.woff2`);
      const viSub = await subsetFont(viBuf, uniqueChars, { targetFormat: 'woff2' });
      rules.push(
        `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:${weight};src:url(data:font/woff2;base64,${viSub.toString('base64')}) format('woff2');}`,
      );
    }
  }

  return rules.join('');
}

export const PALETTES = {
  amber: {
    light: {
      cardBg: '#FFFBF2',
      cardBorder: '#E9D6B0',
      surface: '#FFF4DC',
      surfaceBorder: '#E6CF9E',
      text: '#1F1608',
      textSecondary: '#7C5D32',
      textMuted: '#9E7B48',
      accent: '#D97706',
      accentBright: '#B45309',
      accentSoft: '#FEF3C7',
      emptySquare: '#F4E8CD',
      divider: '#EAD9B7',
      // 7 intensity levels for contribution graph, portrait & waffle blocks
      shades: ['#F4E8CD', '#FDE68A', '#FCD34D', '#F59E0B', '#D97706', '#B45309', '#78350F'],
      streakOutline: '#78350F',
      commitTones: {
        head: '#B45309',
        mid: '#D97706',
        warm: '#F59E0B',
        base: '#9E7B48',
      },
      langShades: ['#D97706', '#F59E0B', '#B45309', '#FBBF24', '#92400E', '#78350F'],
    },
    dark: {
      cardBg: '#110D06',
      cardBorder: '#352610',
      surface: '#1A1309',
      surfaceBorder: '#3E2D13',
      text: '#FEF3C7',
      textSecondary: '#C5A46D',
      textMuted: '#8B7043',
      accent: '#F59E0B',
      accentBright: '#FCD34D',
      accentSoft: '#2E1F08',
      emptySquare: '#1F170B',
      divider: '#33240F',
      shades: ['#1F170B', '#452607', '#78350F', '#B45309', '#D97706', '#F59E0B', '#FCD34D'],
      streakOutline: '#FEF08A',
      commitTones: {
        head: '#FCD34D',
        mid: '#F59E0B',
        warm: '#D97706',
        base: '#92400E',
      },
      langShades: ['#FCD34D', '#F59E0B', '#D97706', '#B45309', '#92400E', '#78350F'],
    },
  },
  red: {
    light: {
      cardBg: '#FBF3EC',
      cardBorder: '#EAD3CC',
      surface: '#F7EAE2',
      surfaceBorder: '#E7CCC3',
      text: '#2E1A1C',
      textSecondary: '#7A5E5A',
      textMuted: '#997A75',
      accent: '#E1141A',
      accentBright: '#C81016',
      accentSoft: '#FBE0DC',
      emptySquare: '#F1E2DD',
      divider: '#EAD3CC',
      shades: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#C81016', '#9A0B10', '#5E0609'],
      streakOutline: '#5E0609',
      commitTones: { head: '#E1141A', mid: '#F08A80', warm: '#C81016', base: '#9A0B10' },
      langShades: ['#E1141A', '#F05A5B', '#C81016', '#9A0B10', '#F79A8F', '#5E0609'],
    },
    dark: {
      cardBg: '#140A0B',
      cardBorder: '#35181B',
      surface: '#1C0E10',
      surfaceBorder: '#431D21',
      text: '#FBF3EC',
      textSecondary: '#A98F8B',
      textMuted: '#7E6663',
      accent: '#FF3A5E',
      accentBright: '#FF6B85',
      accentSoft: '#2E1216',
      emptySquare: '#24100F',
      divider: '#35181B',
      shades: ['#24100F', '#5A0D12', '#9A1218', '#C81016', '#E1141A', '#FF3A5E', '#FF7B93'],
      streakOutline: '#FFD4DC',
      commitTones: { head: '#FF3A5E', mid: '#E1141A', warm: '#C81016', base: '#9A1218' },
      langShades: ['#FF3A5E', '#E1141A', '#F06A78', '#B81018', '#8A0E14', '#5A0D12'],
    },
  },
};

export function getPalette(themeName = 'amber', mode = 'dark') {
  const theme = PALETTES[themeName] || PALETTES.amber;
  return theme[mode] || theme.dark;
}

export const LANGUAGE_COLORS = {
  JavaScript: '#F59E0B',
  TypeScript: '#3178C6',
  'C#': '#178600',
  HTML: '#E34C26',
  CSS: '#563D7C',
  Python: '#3572A5',
  PHP: '#4F5D95',
  PowerShell: '#012456',
  Batchfile: '#C1F12E',
  Dockerfile: '#384D54',
  Shell: '#89E051',
  Java: '#B07219',
};

// 5x7 crisp bitmap font
export const PIXEL_FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '_': ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  '(': ['001', '010', '100', '100', '100', '010', '001'],
  ')': ['100', '010', '001', '001', '001', '010', '100'],
  ' ': ['0', '0', '0', '0', '0', '0', '0'],
};

const CUSTOM_ICONS = {
  windows: {
    type: 'fill',
    path: 'M3 3h8.5v8.5H3V3zm9.5 0H21v8.5h-8.5V3zM3 12.5h8.5V21H3v-8.5zm9.5 0H21V21h-8.5v-8.5z',
  },
  linkedin: {
    type: 'fill',
    path: 'M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z',
  },
  mail: {
    type: 'stroke',
    paths: [
      'M4 6h16c1.1 0 2 .9 2 2v8c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V8c0-1.1.9-2 2-2z',
      'M22 8l-10 6L2 8',
    ],
  },
  globe: {
    type: 'stroke',
    paths: [
      'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z',
      'M2 12h20',
      'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z',
    ],
  },
  terminal: {
    type: 'stroke',
    paths: ['M4 17l6-5-6-5', 'M12 19h8'],
  },
};

export function renderIconSvg(slug, x, y, size, color) {
  const key = (slug || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const siName = key ? `si${key[0].toUpperCase()}${key.slice(1)}` : '';
  const si = simpleIcons[siName];

  const scale = size / 24;
  if (si) {
    return `<g transform="translate(${x}, ${y}) scale(${scale.toFixed(4)})"><path d="${si.path}" fill="${color}"/></g>`;
  }

  const custom = CUSTOM_ICONS[key] || CUSTOM_ICONS.terminal;
  if (custom.type === 'fill') {
    return `<g transform="translate(${x}, ${y}) scale(${scale.toFixed(4)})"><path d="${custom.path}" fill="${color}"/></g>`;
  }

  const strokes = custom.paths
    .map(
      (d) =>
        `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('');
  return `<g transform="translate(${x}, ${y}) scale(${scale.toFixed(4)})">${strokes}</g>`;
}
