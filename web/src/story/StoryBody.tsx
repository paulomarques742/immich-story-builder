import { lazy, Suspense, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { loadFonts, tone, toneVars } from '../lib/theme.ts';
import { placesOf } from '../../../server/src/lib/places.ts';
import type { Block } from '../lib/types.ts';
import { BlockView, StopHead, StoryContext, type MapEdit, type StoryCtx } from './Blocks.tsx';
import { blockPhotos, chapters, type Chapter, type Stop } from './model.ts';
import { locale, t } from '../lib/i18n.ts';

const MapView = lazy(() => import('./MapView.tsx'));

type Props = {
  blocks: Block[]; ctx: StoryCtx; description?: string | null; hasBar?: boolean; foot?: ReactNode;
  // Só no editor: envolve cada bloco com a selecção e as ferramentas.
  wrap?: (b: Block, node: ReactNode, cls: string) => ReactNode; mapEdit?: (b: Block) => MapEdit | undefined;
};
const shortDay = (s: Stop) => `${+s.day.slice(8)} ${new Date(`${s.day}T00:00:00Z`).toLocaleDateString(locale, { month: 'short', timeZone: 'UTC' }).replace('.', '')}`;

export function StoryBody({ blocks, ctx, description, hasBar, foot, wrap, mapEdit }: Props) {
  const { theme, meta, only } = ctx;
  useEffect(() => { void loadFonts(theme.id); }, [theme.id]);
  const list = useMemo(() => {
    const show = only ? blocks.filter((b) => (b.type === 'divider' && b.content.label) || blockPhotos(b).some((id) => only.has(id))) : blocks;
    return chapters(show, meta, theme).filter((c) => !only || c.blocks.length);
  }, [blocks, meta, theme, only]);
  const route = theme.id === 'percurso', hero = blocks[0]?.type === 'hero' ? blocks[0] : null;
  const node = (b: Block, el: ReactNode, cls = `b b-${b.type}`) => (wrap ? wrap(b, el, cls) : <div key={b.id} className={cls}>{el}</div>);
  const first = tone(theme, 0, list[0]?.color);

  return (
    <StoryContext value={ctx}>
      <div className={`story t-${theme.id} ${hasBar ? 'has-bar' : ''} ${route ? 'has-days' : ''}`} style={toneVars(first)}>
        {route && !only && <RouteHead blocks={blocks} meta={meta} onPlace={ctx.openPlace} title={hero?.content.title || ctx.title} text={hero?.content.caption || description} />}
        {route && <Days list={list} />}
        {!route && !hero && !only && <section className="chapter" style={toneVars(first)}><div className="b b-hero"><div className="hero bare"><div className="hero-text"><h1>{ctx.title}</h1>{description && <p>{description}</p>}</div></div></div></section>}
        {list.map(chapterView)}
        {foot}
      </div>
    </StoryContext>
  );

  function chapterView(c: Chapter, at: number) {
    const lead = c.blocks[0] && c.stops.get(c.blocks[0].id);
    return (
      <section key={c.id} className="chapter" id={`c-${c.id}`} style={{ ...toneVars(tone(theme, c.index, c.color)), '--prev': at ? tone(theme, list[at - 1]!.index, list[at - 1]!.color).bg : undefined } as CSSProperties} aria-label={c.title || undefined}>
        {c.divider && node(c.divider, lead ? <StopHead stop={lead} title={c.title} id={c.blocks[0]!.id} /> : <h2 className="chapter-title">{c.title}</h2>, 'b b-title')}
        {c.blocks.map((b, i) => {
          const stop = c.stops.get(b.id), own = b === hero;
          const shown = route && own ? { ...b, content: { ...b.content, title: '', caption: '', eyebrow: '' } } : b;
          return [stop && !(i === 0 && c.divider) && <div className="b b-title" key={`s-${b.id}`}><StopHead stop={stop} id={b.id} /></div>, node(b, <BlockView block={shown} first={own && !route} edit={mapEdit?.(b)} />)];
        })}
      </section>
    );
  }
}

function RouteHead({ blocks, meta, title, text, onPlace }: { onPlace: StoryCtx['openPlace']; blocks: Block[]; meta: StoryCtx['meta']; title: string; text?: string | null }) {
  const p = useMemo(() => placesOf(blocks.flatMap(blockPhotos), meta), [blocks, meta]);
  return <header className="route-head"><h1>{title}</h1>{text && <p>{text}</p>}{p.places.length > 0 ? <Suspense fallback={<div className="map" />}><MapView places={p.places} route={p.route} skin="percurso" still onPlace={onPlace} label={t('Route of the story')} /></Suspense> : <div style={{ height: 28 }} />}</header>;
}

function Days({ list }: { list: Chapter[] }) {
  const days = useMemo(() => { const m = new Map<string, { id: string; stop: Stop }>(); for (const c of list) for (const [id, stop] of c.stops) if (!m.has(stop.day)) m.set(stop.day, { id, stop }); return [...m.values()]; }, [list]);
  const [cur, setCur] = useState('');
  useEffect(() => {
    let frame = 0;
    const on = () => { frame ||= requestAnimationFrame(() => { frame = 0; let at = ''; for (const d of days) { const r = document.getElementById(`p-${d.id}`)?.getBoundingClientRect(); if (r && r.top < innerHeight * 0.4) at = d.id; } setCur(at); }); };
    on(); addEventListener('scroll', on, { passive: true });
    return () => { removeEventListener('scroll', on); cancelAnimationFrame(frame); };
  }, [days]);
  if (days.length < 2) return null;
  return <nav className="days" aria-label={t('Days')}>{days.map((d) => <button type="button" key={d.id} aria-current={d.id === cur || undefined}
    ref={(el) => { if (el && d.id === cur) el.parentElement!.scrollTo({ left: el.offsetLeft - 80, behavior: 'smooth' }); }}
    onClick={() => document.getElementById(`p-${d.id}`)?.scrollIntoView({ behavior: 'smooth' })}>{shortDay(d.stop)}</button>)}</nav>;
}
