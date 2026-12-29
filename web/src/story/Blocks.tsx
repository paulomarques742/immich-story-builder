import { createContext, lazy, Suspense, use, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import type { Places } from '../../../server/src/lib/places.ts';
import type { Media } from '../lib/api.ts';
import type { Block, Content, MetaMap, ThemeConfig } from '../lib/types.ts';
import { Icon } from '../ui.tsx';
import type { PlaceView } from './MapView.tsx';
import { captionOf, openLabel, type Stop } from './model.ts';
import { count, t } from '../lib/i18n.ts';

const MapView = lazy(() => import('./MapView.tsx'));

export type StoryCtx = {
  title: string; theme: ThemeConfig; meta: MetaMap; media: Media; editing?: boolean;
  open?: (id: string) => void; like?: (id: string) => void; liked?: Set<string>; likes?: Record<string, number>; comments?: Record<string, number>;
  only?: Set<string> | null; // filtro por pessoas
  openPlace?: (p: PlaceView) => void; // tocar num pino do mapa
  places?: (c: Content) => Places; // no editor; no viewer os lugares já vêm do servidor
};
export const StoryContext = createContext<StoryCtx>(null!);

/** Ângulo estável por foto, para o tema Álbum não "saltar" a cada desenho. */
const tilt = (id: string) => { let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0; return ((Math.abs(h) % 50) / 10 - 2.5).toFixed(1); };

export function Photo({ id, sizes, ratio, caption, eager, video, className = '' }: { id: string; sizes: string; ratio?: string; caption?: string; eager?: boolean; video?: boolean; className?: string }) {
  const c = use(StoryContext), m = c.meta[id], [pop, setPop] = useState(false), [broken, setBroken] = useState(false);
  const liked = c.liked?.has(id), likes = c.likes?.[id] ?? 0, comments = c.comments?.[id] ?? 0;
  const natural = m?.w && m.h ? `${m.w} / ${m.h}` : '4 / 3';
  const media = broken ? <span className="photo-lost"><Icon name="photo" /><span>{t('Photo unavailable')}</span></span> : <img src={c.media.thumb(id, 'medium')} srcSet={`${c.media.thumb(id, 'thumbnail')} 250w, ${c.media.thumb(id, 'medium')} 800w, ${c.media.thumb(id, 'preview')} 1440w`} sizes={sizes}
    alt={caption || ''} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async" draggable={false} onError={() => setBroken(true)} />;
  const isVideo = video || m?.type === 'VIDEO';
  return (
    <figure className={`photo ${className}`} data-asset={id} style={{ '--ratio': ratio || natural, '--natural': natural, '--tilt': `${tilt(id)}deg` } as CSSProperties}>
      <div className="frame" style={{ backgroundColor: m?.color ?? undefined }}>
        {c.open ? <button type="button" className="open" aria-label={openLabel(isVideo, caption)} onClick={() => c.open!(id)}>{media}</button> : media}
        {isVideo && <span className="play" aria-hidden="true"><Icon name="video" size={26} fill /></span>}
        {c.like && <div className={`marks ${likes || comments || liked ? 'on' : ''}`}>
          {comments > 0 && <button type="button" onClick={() => c.open?.(id)} aria-label={count(comments, 'comment')}><Icon name="chat" size={18} />{comments}</button>}
          <button type="button" className={`${liked ? 'liked' : ''} ${pop ? 'pop' : ''}`} aria-pressed={!!liked} aria-label={t('Like')} onAnimationEnd={() => setPop(false)} onClick={() => { if (!liked) setPop(true); c.like!(id); }}><Icon name="heart" size={18} fill={liked} />{likes > 0 && likes}</button>
        </div>}
      </div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}

function Hero({ block, first }: { block: Block; first?: boolean }) {
  const c = use(StoryContext), { asset_id, title, caption, eyebrow, height = 'full', overlay } = block.content;
  const heading = title || (first ? c.title : ''), text = !!(heading || caption || eyebrow), Tag = first ? 'h1' : 'h2';
  const words = text && <div className="hero-text">{eyebrow && <p className="eyebrow">{eyebrow}</p>}{heading && <Tag>{heading}</Tag>}{caption && caption !== heading && <p>{caption}</p>}</div>;
  // Só no Ecrã inteiro o título fica por cima da fotografia; nos outros temas fica na página.
  const apart = c.theme.id !== 'ecra';
  return <div className={`hero h-${height} ${text && !apart ? 'has-text' : ''} ${overlay ? 'shade' : ''} ${asset_id ? '' : 'bare'}`}>
    {apart && words}
    {asset_id ? <Photo id={asset_id} sizes="100vw" eager={first} caption={undefined} /> : c.editing && <div className="slot"><Icon name="photo" size={30} />{t('Choose a photo')}</div>}
    {!apart && words}
  </div>;
}

const RATIO: Record<string, string> = { square: '1 / 1', landscape: '3 / 2', portrait: '3 / 4' };
export function gridLayout(c: Content): 'single' | 'duo' | 'asymmetric' | 'grid3' | 'grid4' {
  if (c.layout === 'duo' || c.layout === 'asymmetric') return c.layout;
  const cols = c.columns ?? 3;
  return cols === 1 ? 'single' : cols === 2 ? (c.aspect === 'portrait' ? 'duo' : 'asymmetric') : cols === 3 ? 'grid3' : 'grid4';
}
function Grid({ block }: { block: Block }) {
  const c = use(StoryContext), all = block.content.asset_ids ?? [], ids = c.only ? all.filter((id) => c.only!.has(id)) : all;
  if (!ids.length) return c.editing ? <div className="slot"><Icon name="grid" size={30} />{t('Choose the photos')}</div> : null;
  const layout = ids.length === 1 ? 'single' : gridLayout(block.content), ratio = RATIO[block.content.aspect ?? 'square'];
  const ph = (id: string, sizes: string, r?: string) => <Photo key={id} id={id} sizes={sizes} ratio={r} caption={captionOf(block, id)} />;
  let body: ReactNode;
  if (layout === 'single') body = ids.map((id) => ph(id, '(max-width: 900px) 100vw, 1000px'));
  else if (layout === 'asymmetric') {
    body = Array.from({ length: Math.ceil(ids.length / 3) }, (_, i) => ids.slice(i * 3, i * 3 + 3)).map((g, i) => g.length === 3
      ? <div key={g[0]} className={`trio ${i % 2 ? 'flip' : ''}`}>{ph(g[0]!, '(max-width: 900px) 66vw, 700px')}{ph(g[1]!, '(max-width: 900px) 33vw, 350px')}{ph(g[2]!, '(max-width: 900px) 33vw, 350px')}</div>
      : <div key={g[0]} className={`row n${g.length}`}>{g.map((id) => ph(id, `(max-width: 900px) ${100 / g.length}vw, ${1050 / g.length}px`, g.length === 2 ? '1 / 1' : undefined))}</div>);
  } else body = ids.map((id) => ph(id, layout === 'grid4' ? '(max-width: 700px) 33vw, 260px' : layout === 'grid3' ? '(max-width: 700px) 50vw, 350px' : '(max-width: 900px) 50vw, 520px', ratio));
  return <div className={`grid g-${layout} gap-${block.content.gap ?? 'sm'}`} data-n={ids.length}>{body}{block.content.caption && ids.length > 1 && <p className="grid-caption">{block.content.caption}</p>}</div>;
}

export type MapEdit = { onView: (c: [number, number], z: number) => void; onPin?: (lat: number, lng: number) => void };
function MapBlock({ content: x, edit }: { content: Content; edit?: MapEdit }) {
  const c = use(StoryContext), auto = x.mode === 'auto', { places, route } = useMemo(() => (!auto ? { places: x.lat != null && x.lng != null ? [{ lat: x.lat, lng: x.lng, n: 1, photos: [], label: x.label || undefined }] : [], route: [] } : c.places ? c.places(x) : { places: x.places ?? [], route: x.route ?? [] }), [x, c.places]);
  if (!places.length && !edit) return null;
  return <Suspense fallback={<div className="map" />}><MapView places={places} route={x.show_route ? route : null} skin={x.skin} routeColor={x.route_color} center={x.map_center ?? undefined} zoom={x.zoom} closest={x.detail === 'exact' ? 16 : x.detail === 'town' ? 11 : 14} label={auto ? t('Map of the photos') : x.label} onView={edit?.onView} onPin={edit?.onPin} onPlace={c.openPlace} /></Suspense>;
}

function Clip({ block }: { block: Block }) {
  const c = use(StoryContext), { asset_id, caption, autoplay, loop } = block.content;
  if (!asset_id) return c.editing ? <div className="slot"><Icon name="video" size={30} />{t('Choose a video')}</div> : null;
  if (autoplay && !c.editing) {
    // Só arranca quando entra no ecrã, sempre sem som (os browsers bloqueiam o resto).
    return <figure className="photo clip" data-asset={asset_id} style={{ '--ratio': c.meta[asset_id]?.w ? `${c.meta[asset_id]!.w} / ${c.meta[asset_id]!.h}` : '16 / 9' } as CSSProperties}><div className="frame">
      <video src={c.media.video(asset_id)} poster={c.media.thumb(asset_id, 'preview')} muted loop={loop} playsInline controls preload="none"
        ref={(v) => { if (!v) return; const io = new IntersectionObserver(([e]) => { if (e!.isIntersecting) v.play().catch(() => {}); else v.pause(); }, { threshold: 0.4 }); io.observe(v); return () => io.disconnect(); }} />
    </div>{caption && <figcaption>{caption}</figcaption>}</figure>;
  }
  return <Photo id={asset_id} sizes="(max-width: 900px) 100vw, 1000px" caption={caption} video className="clip" />;
}

export function StopHead({ stop, title, id }: { stop: Stop; title?: string; id: string }) {
  return <div className="stop" id={`p-${id}`}><p>{stop.date}, {stop.time}</p>{(title || stop.city) && <h2>{title || stop.city}</h2>}</div>;
}

export function BlockView({ block, first, edit }: { block: Block; first?: boolean; edit?: MapEdit }) {
  const c = use(StoryContext), x = block.content;
  switch (block.type) {
    case 'hero': return <Hero block={block} first={first} />;
    case 'grid': return <Grid block={block} />;
    case 'text': return x.markdown || !c.editing ? <div className={`prose w-${x.max_width ?? 'prose'} ${(x.markdown?.length ?? 0) > 320 ? 'long' : ''}`} style={{ textAlign: x.align }}><Markdown components={{ a: (p) => <a href={p.href} target="_blank" rel="noopener noreferrer">{p.children}</a>, h1: 'h2' }}>{x.markdown ?? ''}</Markdown></div> : <div className="slot"><Icon name="text" size={30} />{t('Write some text')}</div>;
    case 'quote': return x.quote ? <blockquote><p>{x.quote}</p>{x.author && <cite>{x.author}</cite>}</blockquote> : c.editing ? <div className="slot"><Icon name="quote" size={30} />{t('Write a quote')}</div> : null;
    case 'map': return <MapBlock content={x} edit={edit} />;
    case 'video': return <Clip block={block} />;
    case 'spacer': return <div className={`space s-${x.height ?? 'md'}`} />;
    // Fora do editor, os divisores com título já viraram cabeçalhos de capítulo.
    case 'divider': return x.label && c.editing ? <h2 className="chapter-title">{x.label}</h2> : <hr className={x.style === 'space' ? 'blank' : ''} />;
    default: return null;
  }
}
