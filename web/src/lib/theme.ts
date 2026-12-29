import type { CSSProperties } from 'react';
import type { ThemeConfig, ThemeId, Tone } from './types.ts';
import { t } from './i18n.ts';

export const THEMES: { id: ThemeId; name: string; text: string }[] = [
  { id: 'ecra', name: t('Full screen'), text: t('The photo comes first. Each chapter takes the colour of its first photo.') },
  { id: 'album', name: t('Scrapbook'), text: t('Coloured pages, photos stuck on and handwritten captions.') },
  { id: 'percurso', name: t('Route'), text: t('A line connects days and places. It shows the area where the photos were taken.') },
  { id: 'revista', name: t('Magazine'), text: t('Large titles, text in columns and photos that change sides, like a feature article.') },
  { id: 'cinema', name: 'Cinema', text: t('A dark room, poster titles and film-strip grids you swipe through.') },
  { id: 'galeria', name: t('Gallery'), text: t('Whole photos, framed, on coloured walls. Nothing is cropped to fit.') },
  { id: 'festa', name: t('Party'), text: t('Bright colours, confetti and round corners. For birthdays and noisy days.') },
];

// Os seis temas da versão anterior vivem agora como paletas.
export const PALETTES: Record<string, { name: string; tones: Tone[] }> = {
  auto: { name: t('From the photos'), tones: [] },
  memoire: { name: 'Memoire', tones: [{ bg: '#faf8f5', ink: '#1a1814', accent: '#a85a3c' }, { bg: '#ede8e0', ink: '#1a1814', accent: '#a85a3c' }] },
  sepia: { name: t('Sepia'), tones: [{ bg: '#f7edd8', ink: '#2c1810', accent: '#8f5230' }, { bg: '#eeddbe', ink: '#2c1810', accent: '#85492a' }] },
  nordic: { name: t('Nordic'), tones: [{ bg: '#e9f0f5', ink: '#1a2430', accent: '#2f7288' }, { bg: '#1a2430', ink: '#e9f0f5', accent: '#8cc7dc' }] },
  noir: { name: 'Noir', tones: [{ bg: '#111110', ink: '#f0ede8', accent: '#e8d5a8' }, { bg: '#252320', ink: '#f0ede8', accent: '#e8d5a8' }] },
  ocean: { name: t('Ocean'), tones: [{ bg: '#e8f3f8', ink: '#0f2338', accent: '#1f7564' }, { bg: '#0f2338', ink: '#e8f3f8', accent: '#6fd0bb' }] },
  rose: { name: 'Rosé', tones: [{ bg: '#f7e8ef', ink: '#2d1a24', accent: '#ab3d62' }, { bg: '#eddde5', ink: '#2d1a24', accent: '#a5385d' }] },
  natal: { name: t('Christmas'), tones: [{ bg: '#12402f', ink: '#fbf3e4', accent: '#f2c14e' }, { bg: '#8f1d24', ink: '#fff4e6', accent: '#ffd37a' }, { bg: '#f6efe0', ink: '#1d2a22', accent: '#a11f27' }] },
  verao: { name: t('Summer'), tones: [{ bg: '#ffd95a', ink: '#12324a', accent: '#b3261e' }, { bg: '#0a6585', ink: '#ffffff', accent: '#ffe680' }, { bg: '#fff3d6', ink: '#12324a', accent: '#c2410c' }] },
  floresta: { name: t('Forest'), tones: [{ bg: '#20352b', ink: '#eef3e6', accent: '#c5d86d' }, { bg: '#e4ead9', ink: '#1b2b22', accent: '#3d6b35' }] },
};
const PAGES: Tone[] = [
  { bg: '#ffb9cd', ink: '#5c0f22', accent: '#b3192f' }, { bg: '#2143c4', ink: '#ffffff', accent: '#ffe45c' },
  { bg: '#ffe45c', ink: '#3b1622', accent: '#b3192f' }, { bg: '#0f6b57', ink: '#ffffff', accent: '#ffd0dd' }, { bg: '#ff8a6b', ink: '#3b1220', accent: '#5c0f22' },
];
// Cores próprias de cada tema, usadas quando a paleta é "Do tema". O Ecrã inteiro e a Revista tiram-nas das fotos.
const OWN: Partial<Record<ThemeId, Tone[]>> = {
  album: PAGES,
  percurso: [{ bg: '#ffffff', ink: '#101114', accent: '#1f3bff' }],
  cinema: [{ bg: '#0b0b0d', ink: '#f3f1ec', accent: '#ffd84d' }],
  galeria: [{ bg: '#e6e8ea', ink: '#1b1d20', accent: '#7a4a12' }, { bg: '#24443c', ink: '#f4f1e8', accent: '#e8c77c' }, { bg: '#5c1f2e', ink: '#fbf0ec', accent: '#f0c3a0' }, { bg: '#233552', ink: '#f0f3f8', accent: '#d9c48a' }],
  festa: [{ bg: '#5b1fd1', ink: '#ffffff', accent: '#ffd91a' }, { bg: '#ffd91a', ink: '#2b0a52', accent: '#b8105c' }, { bg: '#ff6fa8', ink: '#2b0a52', accent: '#2b0a52' }, { bg: '#086b54', ink: '#ffffff', accent: '#ffe45c' }, { bg: '#1a3fcc', ink: '#ffffff', accent: '#ffb3d1' }],
};
/** Revista: papel branco, com o destaque tirado da fotografia do capítulo. */
function paperTone(color?: string | null): Tone {
  const [h, s] = color ? hsl(color) : [0, 0];
  return { bg: '#ffffff', ink: '#141416', accent: s < 0.1 ? '#141416' : legible(hex(h, Math.max(0.6, s), 0.42), '#ffffff', 4.5) };
}

export const MAX_TONES = 6;
const isHex = (x: unknown): x is string => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
const readTones = (x: unknown): Tone[] => (Array.isArray(x) ? x : []).filter((t) => t && isHex(t.bg) && isHex(t.ink) && isHex(t.accent)).slice(0, MAX_TONES).map(({ bg, ink, accent, title }) => ({ bg, ink, accent, title: isHex(title) ? title : ink }));

export function readTheme(raw: unknown): ThemeConfig {
  const t = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Partial<ThemeConfig> & { id?: string } | null;
  if (!t?.id) return { id: 'ecra', palette: 'auto', accent: null };
  const accent = isHex(t.accent) ? t.accent : null, tones = readTones(t.tones), mine = tones.length ? { tones } : {};
  if (THEMES.some((x) => x.id === t.id)) return { id: t.id as ThemeId, palette: t.palette && (PALETTES[t.palette] || (t.palette === 'custom' && tones.length)) ? t.palette : 'auto', accent, ...mine };
  return { id: 'ecra', palette: PALETTES[t.id] ? t.id : 'auto', accent };
}

// ── Cor ───────────────────────────────────────────────────────────
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const lum = (hex: string) => { const [r, g, b] = rgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05); };
function hsl(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}
function hex(h: number, s: number, l: number) {
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}
/** Aproxima uma cor de claro ou escuro até ter contraste suficiente sobre o fundo. */
export function legible(color: string, bg: string, min: number) {
  let [h, s, l] = hsl(color);
  const step = lum(bg) > 0.18 ? -0.03 : 0.03;
  while (contrast(hex(h, s, l), bg) < min && l > 0 && l < 1) l = Math.min(1, Math.max(0, l + step));
  return hex(h, s, l);
}
/** Fundo, tinta e destaque a partir da cor de uma fotografia. Fotos claras dão páginas vivas; escuras, páginas fundas. */
function photoTone(color: string | null | undefined): Tone {
  if (!color) return { bg: '#0f3326', ink: '#ffffff', accent: '#ffc928' };
  const [h, s, l] = hsl(color);
  if (s < 0.1) return l > 0.6 ? { bg: '#e7e8ea', ink: '#17191c', accent: '#17191c' } : { bg: '#1b1d20', ink: '#ffffff', accent: '#e7e8ea' };
  if (lum(color) > 0.3) {
    const bg = hex(h, Math.min(0.95, Math.max(0.45, s)), Math.max(0.6, l)), ink = legible(hex(h, 0.5, 0.12), bg, 8);
    return { bg, ink, accent: ink };
  }
  const bg = hex(h, Math.min(0.6, Math.max(0.35, s)), 0.15);
  return { bg, ink: '#ffffff', accent: legible(hex(h, 0.8, 0.7), bg, 7) };
}

export function tone(t: ThemeConfig, index: number, color?: string | null): Tone {
  const p = (t.palette === 'custom' ? t.tones : PALETTES[t.palette]?.tones) ?? [];
  const own = p.length ? p : OWN[t.id], base = own ? own[t.id === 'percurso' ? 0 : index % own.length]! : t.id === 'revista' ? paperTone(color) : photoTone(color);
  const accent = t.palette === 'custom' ? base.accent : t.accent ? legible(t.accent, base.bg, 3) : base.accent;
  return { ...base, accent, onAccent: contrast('#ffffff', accent) > contrast('#101010', accent) ? '#ffffff' : '#101010' };
}
/** Ponto de partida para cores à mão: as que a story mostra agora, uma por capítulo e outra para o fim, sem repetidas. */
export function ownTones(t: ThemeConfig, colors: (string | null)[]): Tone[] {
  const out = new Map<string, Tone>(), onAccent = t.id === 'album' || t.id === 'festa';
  for (const [i, c] of (t.id === 'percurso' ? [null] : [...colors, null]).entries()) {
    const { bg, ink, accent } = tone(t, i, c);
    if (out.size < MAX_TONES && !out.has(bg)) out.set(bg, { bg, ink, accent, title: onAccent ? accent : ink });
  }
  return [...out.values()];
}
export const toneVars = (t: Tone) => ({ '--bg': t.bg, '--ink': t.ink, '--accent': t.accent, '--on-accent': t.onAccent, '--title': t.title }) as CSSProperties;

const FONTS: Partial<Record<ThemeId, () => Promise<unknown>>> = {
  album: () => import('./fonts-album.ts'), percurso: () => import('./fonts-percurso.ts'), revista: () => import('./fonts-revista.ts'),
  cinema: () => import('./fonts-cinema.ts'), galeria: () => import('./fonts-galeria.ts'), festa: () => import('./fonts-festa.ts'),
};
export const loadFonts = (id: ThemeId) => FONTS[id]?.() ?? Promise.resolve();
