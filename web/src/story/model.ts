import { locate } from '../../../server/src/lib/places.ts';
import type { Block, MetaMap, ThemeConfig } from '../lib/types.ts';
import { locale, t } from '../lib/i18n.ts';

export type Stop = { day: string; time: string; date: string; city: string | null; asset: string };
export type Chapter = { id: string; title: string; divider: Block | null; index: number; blocks: Block[]; color: string | null; stops: Map<string, Stop> };
export type Shot = { id: string; caption: string; video: boolean };

export const blockPhotos = (b: Block): string[] =>
  b.type === 'grid' ? b.content.asset_ids ?? [] : (b.type === 'hero' || b.type === 'video') && b.content.asset_id ? [b.content.asset_id] : [];

export const captionOf = (b: Block, id: string) =>
  b.content.captions?.[id] || (b.type === 'grid' ? (b.content.asset_ids?.length === 1 ? b.content.caption : '') : b.content.caption || b.content.title) || '';

export const openLabel = (video: boolean, text?: string) => (text ? t(video ? 'Open video: {text}' : 'Open photo: {text}', { text }) : t(video ? 'Open video' : 'Open photo'));

/** Todas as fotos e vídeos por ordem de leitura, sem repetições, para o visualizador. */
export function allShots(blocks: Block[], meta: MetaMap): Shot[] {
  const out = new Map<string, Shot>();
  for (const b of blocks) for (const id of blockPhotos(b)) if (!out.has(id)) out.set(id, { id, caption: captionOf(b, id), video: b.type === 'video' || meta[id]?.type === 'VIDEO' });
  return [...out.values()];
}

export function stopOf(b: Block, meta: MetaMap): Stop | null {
  const id = blockPhotos(b).find((x) => meta[x]?.at), at = id && meta[id]!.at;
  if (!id || !at) return null;
  // A hora já vem no fuso do local da foto: lê-se tal como está, sem converter.
  const d = new Date(`${at.slice(0, 19)}Z`);
  if (Number.isNaN(+d)) return null;
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale, { ...o, timeZone: 'UTC' });
  const week = f({ weekday: 'long' }).replace('-feira', '');
  return { day: at.slice(0, 10), time: at.slice(11, 16), date: `${week[0]!.toUpperCase()}${week.slice(1)}, ${f({ day: 'numeric', month: 'long' })}`, city: meta[id]!.city, asset: id };
}

/** Capítulos: cada divisor com título abre um. No Percurso, cada bloco que muda de dia ou de lugar marca uma paragem. */
export function chapters(blocks: Block[], meta: MetaMap, theme: ThemeConfig): Chapter[] {
  const out: Chapter[] = [];
  const open = (id: string, title: string, divider: Block | null) => { const c: Chapter = { id, title, divider, index: out.length, blocks: [], color: null, stops: new Map() }; out.push(c); return c; };
  // Uma foto sem GPS herda o lugar da mais próxima no tempo, para o título da paragem não ficar vazio.
  const where = theme.id === 'percurso' ? locate(blocks.flatMap(blockPhotos), meta) : null;
  let cur = null as Chapter | null, last = null as Stop | null;
  for (const b of blocks) {
    const heading = b.type === 'divider' && !!b.content.label?.trim();
    if (heading) cur = open(b.id, b.content.label!.trim(), b);
    else {
      cur ??= open('inicio', '', null);
      cur.blocks.push(b);
    }
    cur!.color ??= blockPhotos(b).map((id) => meta[id]?.color).find(Boolean) ?? null;
    if (where) {
      const s = stopOf(b, meta);
      if (s) s.city ??= where.get(s.asset)?.city ?? null;
      if (s && (s.day !== last?.day || (s.city && s.city !== last?.city) || !cur!.stops.size)) cur!.stops.set(b.id, s);
      if (s) last = { ...s, city: s.city ?? last?.city ?? null };
    }
  }
  return out;
}
