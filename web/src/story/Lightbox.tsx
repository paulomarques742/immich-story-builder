import PhotoSwipe from 'photoswipe';
import 'photoswipe/style.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { type Media } from '../lib/api.ts';
import type { MetaMap } from '../lib/types.ts';
import { Btn, Icon } from '../ui.tsx';
import type { Shot } from './model.ts';
import { count, t } from '../lib/i18n.ts';

type Props = {
  shots: Shot[]; start: string; meta: MetaMap; media: Media; liked?: Set<string>; likes?: Record<string, number>; comments?: Record<string, number>; paused: boolean;
  onChange: (id: string) => void; onClose: () => void; onLike?: (id: string, on?: boolean) => void; onComments?: (id: string) => void;
  link?: (id: string) => ReactNode; // fora de uma story, em vez de gostos e comentários
};

// O PhotoSwipe ignora pedidos de fecho enquanto a abertura ainda está a animar.
const whenOpen = (p: PhotoSwipe, f: () => void) => { if (p.opener.isOpen) f(); else p.on('openingAnimationEnd', f); };

/** Visualizador: arrastar para mudar, beliscar para ampliar, puxar para fechar, dois toques para gostar. */
export default function Lightbox(p: Props) {
  const [root, setRoot] = useState<HTMLElement | null>(null), [cur, setCur] = useState(p.start), [burst, setBurst] = useState(0), live = useRef(p), box = useRef<PhotoSwipe>(null);
  live.current = p;
  useEffect(() => {
    const { shots, meta, media } = p;
    const dataSource = shots.map((s) => {
      const m = meta[s.id];
      // Sem dimensões conhecidas a foto entra como HTML, para nunca aparecer deformada.
      if (s.video || !m?.w || !m.h) return { type: 'custom', shot: s, html: ' ' };
      const k = 1440 / Math.max(m.w, m.h), w = Math.round(m.w * k), h = Math.round(m.h * k);
      return { shot: s, src: media.thumb(s.id, 'preview'), srcset: `${media.thumb(s.id, 'medium')} ${Math.min(800, w)}w, ${media.thumb(s.id, 'preview')} ${w}w`, msrc: media.thumb(s.id, 'medium'), w, h, alt: s.caption };
    });
    let gone = false; // destroy() passa sempre por close(): só conta como fechar se este componente ainda existir
    const pswp = new PhotoSwipe({
      dataSource, index: Math.max(0, shots.findIndex((s) => s.id === p.start)), bgOpacity: 1, showHideAnimationType: 'fade', trapFocus: false, loop: false, preload: [1, 2],
      close: false, zoom: false, counter: false, arrowPrevTitle: t('Previous'), arrowNextTitle: t('Next'), errorMsg: t('This photo couldn’t be opened'),
      secondaryZoomLevel: (z) => z.fit * 2.5, maxZoomLevel: (z) => z.fit * 5, bgClickAction: 'toggle-controls', tapAction: 'toggle-controls',
      doubleTapAction: p.onLike ? () => { live.current.onLike!(shots[pswp.currIndex]!.id, true); setBurst((n) => n + 1); } : 'zoom',
    });
    pswp.on('contentLoad', (e) => {
      const shot: Shot = e.content.data.shot;
      if (e.content.data.type !== 'custom') return;
      e.preventDefault();
      const box = Object.assign(document.createElement('div'), { className: 'pswp__content lb-media' });
      if (shot.video) box.append(Object.assign(document.createElement('video'), { src: media.video(shot.id), poster: media.thumb(shot.id, 'preview'), controls: true, playsInline: true, preload: 'none' }));
      else box.append(Object.assign(document.createElement('img'), { src: media.thumb(shot.id, 'preview'), alt: shot.caption }));
      e.content.element = box; e.content.state = 'loaded';
    });
    const clip = (c: { element?: HTMLElement }) => c.element?.querySelector?.('video');
    pswp.on('contentActivate', ({ content }) => { clip(content)?.play().catch(() => {}); });
    pswp.on('contentDeactivate', ({ content }) => clip(content)?.pause());
    // Na faixa dos controlos do vídeo, o dedo mexe no vídeo e não no visualizador.
    pswp.on('pointerDown', (e) => { const t = e.originalEvent.target as HTMLElement; if (t.tagName === 'VIDEO' && (e.originalEvent as PointerEvent).clientY > t.getBoundingClientRect().bottom - 70) e.preventDefault(); });
    pswp.on('keydown', (e) => { if (live.current.paused || (e.originalEvent.target as Element)?.closest?.('input, textarea')) e.preventDefault(); });
    pswp.on('change', () => { const id = shots[pswp.currIndex]!.id; setCur(id); live.current.onChange(id); });
    pswp.on('destroy', () => { if (gone) return; setRoot(null); live.current.onClose(); });
    box.current = pswp;
    pswp.init();
    setRoot(pswp.element!);
    return () => { gone = true; whenOpen(pswp, () => pswp.destroy()); };
  }, []);
  if (!root) return null;
  const at = p.shots.findIndex((s) => s.id === cur), shot = p.shots[at];
  if (!shot) return null;
  const liked = !!p.liked?.has(cur), likes = p.likes?.[cur] ?? 0, comments = p.comments?.[cur] ?? 0;
  return createPortal(<div className="lb">
    <div className="lb-top"><span>{t('{n} of {total}', { n: at + 1, total: p.shots.length })}</span><Btn icon="close" label={t('Close')} kind="plain" onClick={() => { const b = box.current; if (b) whenOpen(b, () => b.close()); }} /></div>
    {burst > 0 && <span key={burst} className="burst" aria-hidden="true"><Icon name="heart" size={110} fill /></span>}
    <div className="lb-foot">
      {shot.caption && <p>{shot.caption}</p>}
      <div>{p.link?.(cur)}{p.onLike && <button type="button" className={liked ? 'liked' : ''} aria-pressed={liked} aria-label={likes ? t('Like, {n}', { n: likes }) : t('Like')} onClick={() => p.onLike!(cur)}><Icon name="heart" size={26} fill={liked} />{likes || ''}</button>}
        {p.onComments && <button type="button" onClick={() => p.onComments!(cur)}><Icon name="chat" size={26} />{comments ? count(comments, 'comment') : t('Comment')}</button>}
        <a href={p.media.original(cur)} download aria-label={t('Download original')}><Icon name="download" size={26} /></a></div>
    </div>
  </div>, root);
}
