import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, horizontalListSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, libraryMedia, message, newId, plural, useLoad } from '../lib/api.ts';
import { readTheme } from '../lib/theme.ts';
import type { Block, BlockType, Content, Contribution, ThemeConfig } from '../lib/types.ts';
import { mapPlaces } from '../../../server/src/lib/places.ts';
import { blockPhotos } from '../story/model.ts';
import { StoryBody } from '../story/StoryBody.tsx';
import { usePage } from '../App.tsx';
import { Btn, confirm, Empty, Failed, Icon, Loading, Sheet, Toggle, toast } from '../ui.tsx';
import { fitByDate, gridOf, useDoc, type Doc } from './doc.ts';
import { BlockPanel, ThemePanel, TYPES, useDragSensors } from './Panel.tsx';
import { AlbumImporter, AssetGrid, AssetPicker } from './Pickers.tsx';
import { PublishSheet, StorySettings } from './StorySettings.tsx';

const wide = matchMedia('(min-width: 1000px)');
const useWide = () => useSyncExternalStore((f) => { wide.addEventListener('change', f); return () => wide.removeEventListener('change', f); }, () => wide.matches);
const EMPTY: Record<BlockType, Block['content']> = {
  hero: { title: '', caption: '', height: 'full', overlay: false }, grid: { asset_ids: [], columns: 3, gap: 'sm', aspect: 'square', caption: '' }, text: { markdown: '', align: 'left', max_width: 'prose' }, quote: { quote: '', author: '' },
  map: { mode: 'manual', lat: null, lng: null, zoom: 12, label: '', skin: 'standard' }, video: { caption: '', autoplay: false, loop: false }, divider: { style: 'line', label: 'Novo capítulo' }, spacer: { height: 'md' },
};
type Pick = { kind: 'photos' | 'photo' | 'video' | 'map' | 'cover'; into: string | null; type?: BlockType };
type Open = null | 'insert' | 'import' | 'settings' | 'publish' | 'fresh' | 'contrib' | 'more' | { pick: Pick };

export default function Editor() {
  const { id } = useParams(), doc = useDoc(id!);
  usePage(doc.story?.title ?? 'Editor', '#0a261c');
  if (doc.error) return <Failed text={doc.error.message} retry={() => doc.load()} />;
  if (!doc.story) return <Loading />;
  return <Workspace doc={doc} />;
}

function Workspace({ doc }: { doc: Doc }) {
  const story = doc.story!, { blocks, meta, set, patch } = doc, isWide = useWide(), nav = useNavigate();
  const [params, setParams] = useSearchParams(), [sel, setSel] = useState<string | null>(null), [panel, setPanel] = useState<null | 'block' | 'theme'>(null);
  const [open, setOpen] = useState<Open>(params.has('importar') ? 'import' : params.has('contribuicoes') ? 'contrib' : null);
  const cur = blocks.find((b) => b.id === sel) ?? null, index = cur ? blocks.indexOf(cur) : -1, canvas = useRef<HTMLDivElement>(null);
  const theme = useMemo(() => readTheme(story.theme), [story.theme]), used = useMemo(() => new Set(blocks.flatMap(blockPhotos)), [blocks]);
  useEffect(() => { if (params.size) setParams({}, { replace: true }); }, []);
  useEffect(() => { if (doc.recovered) toast('Recuperadas alterações que não tinham sido guardadas'); }, [doc.recovered]);

  const show = (bid: string) => requestAnimationFrame(() => canvas.current?.querySelector(`[data-block="${bid}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  const select = (bid: string, scroll = false) => { if (bid === sel && !isWide) setPanel('block'); else if (panel === 'theme') setPanel(null); setSel(bid); if (scroll) show(bid); };
  const add = (list: Block[], edit = true) => { set((l) => { const at = sel ? l.findIndex((b) => b.id === sel) + 1 : l.length; return [...l.slice(0, at), ...list, ...l.slice(at)]; }); const b = list[0]!; setSel(b.id); setPanel(edit ? 'block' : null); setTimeout(() => show(b.id), 80); };
  const remove = () => { if (!cur) return; const next = blocks[index + 1] ?? blocks[index - 1]; set((l) => l.filter((b) => b.id !== cur.id)); setSel(next?.id ?? null); setPanel(null); toast('Bloco apagado. Podes anular.'); };
  const move = (d: number) => { if (cur && blocks[index + d]) { set((l) => arrayMove(l, index, index + d)); show(cur.id); } };
  const duplicate = () => cur && add([{ ...cur, id: newId(), content: structuredClone(cur.content) }], false);

  const insert = (type: BlockType) => {
    if (type === 'hero' || type === 'grid' || type === 'video') setOpen({ pick: { kind: type === 'grid' ? 'photos' : type === 'video' ? 'video' : 'photo', into: null, type } });
    else {
      setOpen(null);
      // Um mapa novo mostra logo onde as fotos foram tiradas, se alguma tiver localização.
      const auto = type === 'map' && [...used].some((x) => meta[x]?.lat != null);
      add([{ id: newId(), type, content: { ...EMPTY[type], ...(auto && { mode: 'auto' as const, source: 'story' as const }) } }]);
    }
  };
  const picked = async ({ kind, into, type }: Pick, ids: string[]) => {
    setOpen(kind === 'cover' ? 'settings' : null);
    if (kind === 'cover') { try { doc.setStory(await api('PUT', `/stories/${story.id}`, { cover_asset_id: ids[0] })); } catch (e) { toast(message(e)); } return; }
    const m = await doc.needMeta(ids);
    if (kind === 'map') { if (ids.some((x) => m[x]?.lat != null)) patch(into!, { mode: 'auto', source: 'chosen', asset_ids: ids, map_center: undefined }); else toast('Estas fotos não têm localização'); return; }
    if (into) { const b = blocks.find((x) => x.id === into)!; patch(into, kind === 'photos' ? { asset_ids: [...new Set([...(b.content.asset_ids ?? []), ...ids])] } : { asset_id: ids[0] }); return; }
    if (type === 'grid') add([gridOf(ids)], false); else add([{ id: newId(), type: type!, content: { ...EMPTY[type!], asset_id: ids[0] } }]);
  };
  const place = async (ids: string[]) => { const m = await doc.needMeta([...ids, ...used]); set((l) => fitByDate(l, ids.filter((x) => !used.has(x)), m)); };

  // ── Tema: vê-se logo, guarda-se pouco depois ──
  const wait = useRef(0);
  const setTheme = (t: ThemeConfig) => { doc.setStory((s) => s && { ...s, theme: t }); clearTimeout(wait.current); wait.current = window.setTimeout(() => { api('PUT', `/stories/${story.id}`, { theme: t }).then(() => { if (t.id === 'percurso') void doc.needMeta([]); }).catch((e) => toast(message(e))); }, 400); };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as Element).closest('input, textarea, select, dialog')) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? doc.redo() : doc.undo(); } else if (mod && k === 'y') { e.preventDefault(); doc.redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && cur) { e.preventDefault(); remove(); } else if (e.key === 'Escape') { setSel(null); setPanel(null); }
    };
    addEventListener('keydown', on); return () => removeEventListener('keydown', on);
  });

  const places = useCallback((c: Content) => mapPlaces(c, [...used], meta), [used, meta]);
  const ctx = useMemo(() => ({ title: story.title, theme, meta, media: libraryMedia, editing: true, places }), [story.title, theme, meta, places]);
  const wrap = (b: Block, node: ReactNode, cls: string) => <div key={b.id} data-block={b.id} className={`${cls} ed-b ${b.id === sel ? 'on' : ''}`} role="button" tabIndex={0} aria-label={`${TYPES[b.type].name}, editar`} aria-pressed={b.id === sel}
    onClick={(e) => { e.stopPropagation(); if (!(b.id === sel && b.type === 'map')) select(b.id); }} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setSel(b.id); setPanel('block'); } }}>{node}</div>;
  const mapEdit = useCallback((b: Block) => (b.id === sel ? { onView: (map_center: [number, number], zoom: number) => patch(b.id, { map_center, zoom }, 'view'), onPin: b.content.mode === 'auto' ? undefined : (lat: number, lng: number) => patch(b.id, { lat, lng }, 'pin') } : undefined), [sel, patch]);

  const status = { saved: 'Guardado', saving: 'A guardar', offline: 'Sem rede, guardado aqui', conflict: 'Por resolver' }[doc.state];
  const showPanel = panel === 'theme' || (!!cur && (isWide || panel === 'block'));
  return <div className={`ed ${showPanel ? 'with-panel' : ''}`}>
    <header className="ed-top"><Btn icon="back" label="Voltar às stories" kind="plain" onClick={() => nav('/dashboard')} />
      <button type="button" className="ed-title" onClick={() => setOpen('settings')}><strong>{story.title}</strong><small role="status">{status}</small></button>
      <Btn icon="undo" label="Anular" kind="plain" disabled={!doc.canUndo} onClick={doc.undo} /><Btn icon="redo" label="Refazer" kind="plain" disabled={!doc.canRedo} onClick={doc.redo} />
      <Btn kind="main" onClick={() => setOpen('publish')}>{story.published ? 'Partilhar' : 'Publicar'}</Btn></header>

    <aside className="ed-strip"><Strip blocks={blocks} sel={sel} vertical={isWide} onSelect={(b) => select(b, true)} onMove={(a, b) => set((l) => arrayMove(l, a, b))} /></aside>

    <div className="ed-canvas" ref={canvas} onClick={() => { setSel(null); setPanel(null); }}>
      {blocks.length ? <div className="ed-page"><StoryBody blocks={blocks} ctx={ctx} description={story.description} wrap={wrap} mapEdit={mapEdit} /></div> :
        <Empty title="Uma página em branco"><p>Começa por um álbum do Immich ou junta blocos um a um.</p><Btn kind="main" icon="album" onClick={() => setOpen('import')}>Importar álbum</Btn><Btn icon="plus" onClick={() => setOpen('insert')}>Juntar bloco</Btn></Empty>}
    </div>

    <div className="ed-tools" role="toolbar" aria-label="Ferramentas">
      <Btn kind="main" icon="plus" label="Juntar bloco" onClick={() => setOpen('insert')} />
      {cur ? <>
        <Tool icon="gear" text="Editar" onClick={() => setPanel('block')} className="narrow" />
        {(cur.type === 'grid' || cur.type === 'hero' || cur.type === 'video') && <Tool icon={cur.type === 'video' ? 'video' : 'photo'} text={cur.type === 'grid' ? 'Fotos' : 'Trocar'} onClick={() => setOpen({ pick: { kind: cur.type === 'grid' ? 'photos' : cur.type === 'video' ? 'video' : 'photo', into: cur.id } })} />}
        <Tool icon="left" text="Subir" disabled={!index} onClick={() => move(-1)} className="up" /><Tool icon="right" text="Descer" disabled={index === blocks.length - 1} onClick={() => move(1)} className="down" />
        <Tool icon="copy" text="Duplicar" onClick={duplicate} /><Tool icon="trash" text="Apagar" onClick={remove} /></> : <>
        <Tool icon="palette" text="Tema" onClick={() => setPanel('theme')} /><Tool icon="gear" text="Definições" onClick={() => setOpen('settings')} /><Link className="tool" to={`/${story.slug}`}><Icon name="eye" /><span>Ver</span></Link>
        {doc.fresh.length > 0 && <Tool icon="photo" text="Fotos novas" badge={doc.fresh.length} onClick={() => setOpen('fresh')} />}<Tool icon="inbox" text="Enviadas" badge={doc.contributions} onClick={() => setOpen('contrib')} /></>}
    </div>

    {showPanel && <section className="ed-panel" aria-label={panel === 'theme' ? 'Tema' : TYPES[cur!.type].name}><header><h2>{panel === 'theme' ? 'Aspecto' : TYPES[cur!.type].name}</h2><Btn icon="check" label="Feito" kind="plain" onClick={() => { setPanel(null); if (isWide) setSel(null); }} /></header>
      <div>{panel === 'theme' ? <ThemePanel raw={story.theme} blocks={blocks} meta={meta} onChange={setTheme} /> : <BlockPanel key={cur!.id} block={cur!} blocks={blocks} meta={meta} patch={(c, k) => patch(cur!.id, c, k)} pick={(kind) => setOpen({ pick: { kind, into: cur!.id } })} />}</div></section>}

    {open === 'insert' && <Sheet title="Juntar" onClose={() => setOpen(null)}><p className="note">{cur ? `Entra a seguir a: ${TYPES[cur.type].name}` : 'Entra no fim da story'}</p><div className="insert">{(Object.keys(TYPES) as BlockType[]).map((t) => <button type="button" key={t} onClick={() => insert(t)}><Icon name={TYPES[t].icon} size={26} /><strong>{TYPES[t].name}</strong><small>{TYPES[t].text}</small></button>)}</div><Btn icon="album" className="wide" onClick={() => setOpen('import')}>Importar álbum inteiro</Btn></Sheet>}
    {open === 'import' && <AlbumImporter onClose={() => setOpen(null)} onImport={async (ids) => { try { await doc.importAlbums(ids); setOpen(null); toast('Álbum importado'); } catch (e) { toast(message(e)); } }} />}
    {open === 'settings' && <StorySettings story={story} onChange={doc.setStory} onClose={() => setOpen(null)} onCover={() => setOpen({ pick: { kind: 'cover', into: null } })} />}
    {open === 'publish' && <PublishSheet story={story} onChange={doc.setStory} onClose={() => setOpen(null)} />}
    {open === 'fresh' && <Fresh doc={doc} place={place} onClose={() => setOpen(null)} />}
    {open === 'contrib' && <Contributions doc={doc} place={place} onClose={() => setOpen(null)} />}
    {open && typeof open === 'object' && <AssetPicker title={open.pick.kind === 'video' ? 'Escolher vídeo' : open.pick.kind === 'photos' || open.pick.kind === 'map' ? 'Escolher fotos' : 'Escolher foto'} storyId={story.id} used={used} single={open.pick.kind === 'photo' || open.pick.kind === 'video' || open.pick.kind === 'cover'}
      type={open.pick.kind === 'video' ? 'VIDEO' : open.pick.kind === 'photos' ? undefined : 'IMAGE'} onClose={() => setOpen(open.pick.kind === 'cover' ? 'settings' : null)} onDone={(ids) => picked(open.pick, ids)} />}
    {doc.state === 'conflict' && <Sheet title="A story mudou noutro lado" onClose={() => {}} foot={<><Btn onClick={() => doc.resolve(false)}>Usar a outra</Btn><Btn kind="main" onClick={() => doc.resolve(true)}>Ficar com esta</Btn></>}><p>Foi alterada noutro dispositivo ou chegaram fotos novas do álbum enquanto editavas. Com qual queres ficar? A outra versão perde-se.</p></Sheet>}
  </div>;
}

function Tool({ icon, text, badge, className = '', ...p }: { icon: string; text: string; badge?: number; className?: string; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className={`tool ${className}`} {...p}><Icon name={icon} /><span>{text}</span>{!!badge && <span className="badge">{badge}</span>}</button>;
}

function Strip({ blocks, sel, vertical, onSelect, onMove }: { blocks: Block[]; sel: string | null; vertical: boolean; onSelect: (id: string) => void; onMove: (from: number, to: number) => void }) {
  const sensors = useDragSensors(), ids = blocks.map((b) => b.id);
  const end = ({ active, over }: DragEndEvent) => { if (over && over.id !== active.id) onMove(ids.indexOf(String(active.id)), ids.indexOf(String(over.id))); };
  return <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}><SortableContext items={ids} strategy={vertical ? verticalListSortingStrategy : horizontalListSortingStrategy}><div className="strip">{blocks.map((b) => <Scene key={b.id} b={b} on={b.id === sel} onClick={() => onSelect(b.id)} />)}</div></SortableContext></DndContext>;
}
function Scene({ b, on, onClick }: { b: Block; on: boolean; onClick: () => void }) {
  const s = useSortable({ id: b.id }), el = useRef<HTMLButtonElement | null>(null), photos = blockPhotos(b), x = b.content, own = x.title || x.label || x.caption || x.quote || x.markdown?.slice(0, 60);
  useEffect(() => { if (on) el.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); }, [on]);
  return <button type="button" ref={(n) => { s.setNodeRef(n); el.current = n; }} className={`scene s-${b.type} ${s.isDragging ? 'drag' : ''}`} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }} {...s.attributes} {...s.listeners} aria-pressed={on} aria-label={`${TYPES[b.type].name}, segura e arrasta para mudar a ordem`} onClick={onClick}>
    <span className="pic">{photos[0] ? <img src={libraryMedia.thumb(photos[0])} alt="" loading="lazy" draggable={false} /> : <Icon name={TYPES[b.type].icon} />}{photos.length > 1 && <i>{photos.length}</i>}</span><span className="what"><strong>{own || TYPES[b.type].name}</strong>{own && <small>{TYPES[b.type].name}</small>}</span></button>;
}

function Fresh({ doc, place, onClose }: { doc: Doc; place: (ids: string[]) => Promise<void>; onClose: () => void }) {
  const [chosen, setChosen] = useState(doc.fresh), [busy, setBusy] = useState(false);
  const finish = async (ids: string[]) => { setBusy(true); try { if (ids.length) await place(ids); await api('POST', `/stories/${doc.story!.id}/sync/dismiss`); doc.setFresh([]); onClose(); toast(ids.length ? `${plural(ids.length, 'foto encaixada', 'fotos encaixadas')} pela data` : 'Fotos novas ignoradas'); } catch (e) { toast(message(e)); setBusy(false); } };
  return <Sheet full title={plural(doc.fresh.length, 'foto nova', 'fotos novas')} onClose={onClose} foot={<><Btn disabled={busy} onClick={() => finish([])}>Ignorar</Btn><Btn kind="main" busy={busy} disabled={!chosen.length} onClick={() => finish(chosen)}>Encaixar {chosen.length}</Btn></>}>
    <p className="note">Chegaram aos álbuns desta story. Entram no dia a que pertencem; as que não escolheres ficam de fora.</p><AssetGrid assets={doc.fresh.map((id) => ({ id, type: doc.meta[id]?.type ?? 'IMAGE', at: doc.meta[id]?.at ?? null }))} chosen={chosen} onToggle={(id) => setChosen((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))} /></Sheet>;
}

function Contributions({ doc, place, onClose }: { doc: Doc; place: (ids: string[]) => Promise<void>; onClose: () => void }) {
  const url = `/stories/${doc.story!.id}/contributions`, { data, error, reload } = useLoad<Contribution[]>(url), [fit, setFit] = useState(true), [busy, setBusy] = useState('');
  useEffect(() => { if (data) doc.setContributions(data.filter((c) => c.status === 'pending').length); }, [data]);
  const act = async (c: Contribution, status: 'approved' | 'rejected' | 'delete') => {
    if (status === 'delete' && !await confirm({ title: 'Retirar da lista?', text: 'O ficheiro continua no Immich.', action: 'Retirar', danger: true })) return;
    setBusy(c.id);
    try { if (status === 'delete') await api('DELETE', `${url}/${c.id}`); else await api('PATCH', `${url}/${c.id}`, { status }); if (status === 'approved' && fit && c.immich_asset_id) await place([c.immich_asset_id]); await reload(); } catch (e) { toast(message(e)); }
    setBusy('');
  };
  const list = data && [...data].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'));
  return <Sheet full title="Fotos enviadas" onClose={onClose}>{!doc.story!.contributions_enabled && <p className="note">Esta story ainda não aceita fotos de quem visita. Liga essa opção nas definições; precisa de password.</p>}
    {!!list?.length && <Toggle label="Encaixar logo na story as que aprovar" checked={fit} onChange={setFit} />}
    {error ? <Failed text={error.message} retry={reload} /> : !list ? <Loading /> : !list.length ? <p className="note">Ainda ninguém enviou fotos.</p> : <ul className="contribs">{list.map((c) => <li key={c.id}>{c.immich_asset_id && <img src={libraryMedia.thumb(c.immich_asset_id, 'medium')} alt={c.original_name} loading="lazy" />}<div><strong>{c.uploader_name || 'Sem nome'}</strong><small>{c.status === 'pending' ? 'Por rever' : c.status === 'approved' ? 'Aprovada' : 'Recusada'}</small></div>
      <div className="pair">{c.status !== 'approved' && <Btn kind="main" busy={busy === c.id} onClick={() => act(c, 'approved')}>Aprovar</Btn>}{c.status === 'pending' ? <Btn disabled={busy === c.id} onClick={() => act(c, 'rejected')}>Recusar</Btn> : <Btn icon="trash" label="Retirar da lista" disabled={busy === c.id} onClick={() => act(c, 'delete')} />}</div></li>)}</ul>}</Sheet>;
}
