import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useRef, useState } from 'react';
import { mapPlaces } from '../../../server/src/lib/places.ts';
import { libraryMedia } from '../lib/api.ts';
import { contrast, legible, MAX_TONES, ownTones, PALETTES, readTheme, THEMES } from '../lib/theme.ts';
import type { Block, BlockType, Content, MetaMap, ThemeConfig, Tone } from '../lib/types.ts';
import { gridLayout } from '../story/Blocks.tsx';
import { blockPhotos, chapters } from '../story/model.ts';
import { Btn, Choice, confirm, Field, Icon, Toggle, toast } from '../ui.tsx';
import { count, t } from '../lib/i18n.ts';

export const TYPES: Record<BlockType, { name: string; icon: string; text: string }> = {
  hero: { name: t('Cover'), icon: 'hero', text: t('Large photo with a title') }, grid: { name: t('Photos'), icon: 'grid', text: t('One or several') }, text: { name: t('Text'), icon: 'text', text: t('Paragraphs, lists, links') },
  divider: { name: t('Chapter'), icon: 'divider', text: t('A title that starts a new part') }, quote: { name: t('Quote'), icon: 'quote', text: t('A sentence that stands out') }, map: { name: t('Map'), icon: 'map', text: t('A place or the route') },
  video: { name: t('Video'), icon: 'video', text: t('A video from Immich') }, spacer: { name: t('Space'), icon: 'height', text: t('Some air between blocks') },
};
export const useDragSensors = () => useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

function Tile({ id, active, onClick }: { id: string; active: boolean; onClick: () => void }) {
  const s = useSortable({ id });
  return <button type="button" ref={s.setNodeRef} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition, zIndex: s.isDragging ? 2 : undefined }} {...s.attributes} {...s.listeners} aria-pressed={active} aria-label={t('Photo, drag to change the order')} onClick={onClick}><img src={libraryMedia.thumb(id)} alt="" draggable={false} /></button>;
}

type Props = { block: Block; blocks: Block[]; meta: MetaMap; patch: (c: Partial<Content>, key?: string) => void; pick: (kind: 'photos' | 'photo' | 'video' | 'map') => void };
export function BlockPanel({ block, blocks, meta, patch, pick }: Props) {
  const c = block.content, [sel, setSel] = useState<string | null>(null), sensors = useDragSensors(), area = useRef<HTMLTextAreaElement>(null);
  const field = (k: 'title' | 'caption' | 'eyebrow' | 'author' | 'label' | 'quote', label: string, long?: boolean, hint?: string) => <Field label={label} hint={hint}>{long ? <textarea rows={2} value={c[k] ?? ''} onChange={(e) => patch({ [k]: e.target.value }, k)} /> : <input value={c[k] ?? ''} onChange={(e) => patch({ [k]: e.target.value }, k)} />}</Field>;

  switch (block.type) {
    case 'hero': return <>
      <Btn icon="photo" className="wide" onClick={() => pick('photo')}>{c.asset_id ? t('Replace photo') : t('Choose photo')}</Btn>
      {field('title', t('Title'), false, block === blocks[0] ? t('Leave empty to use the story title.') : undefined)}{field('caption', t('Subtitle'))}{field('eyebrow', t('Line above the title'))}
      <Choice label={t('Height')} value={(c.height as 'full') ?? 'full'} options={[['full', t('Full screen')], ['half', t('Medium|height')], ['medium', t('Low')]]} onChange={(height) => patch({ height })} />
      <Toggle label={t('Always darken the bottom of the photo')} checked={!!c.overlay} onChange={(overlay) => patch({ overlay })} /></>;

    case 'grid': {
      const ids = c.asset_ids ?? [], cur = sel && ids.includes(sel) ? sel : null, layout = ids.length ? gridLayout(c) : 'grid3';
      const setLayout = (l: typeof layout) => patch({ single: { columns: 1, layout: undefined }, duo: { columns: 2, layout: 'duo' }, asymmetric: { columns: 2, layout: 'asymmetric' }, grid3: { columns: 3, layout: undefined }, grid4: { columns: 4, layout: undefined } }[l]);
      const end = ({ active, over }: DragEndEvent) => { if (over && over.id !== active.id) patch({ asset_ids: arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))) }); };
      const drop = (id: string) => { const captions = { ...c.captions }; delete captions[id]; patch({ asset_ids: ids.filter((x) => x !== id), captions }); setSel(null); };
      return <>
        <Btn icon="plus" className="wide" onClick={() => pick('photos')}>{t('Add photos')}</Btn>
        {ids.length > 0 && <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}><SortableContext items={ids} strategy={rectSortingStrategy}><div className="tiles">{ids.map((id) => <Tile key={id} id={id} active={cur === id} onClick={() => setSel(cur === id ? null : id)} />)}</div></SortableContext></DndContext>}
        {cur ? <div className="tile-edit"><Field label={t('Caption for this photo')}><input value={c.captions?.[cur] ?? ''} onChange={(e) => patch({ captions: { ...c.captions, [cur]: e.target.value } }, `cap-${cur}`)} /></Field><Btn icon="trash" onClick={() => drop(cur)}>{t('Remove photo')}</Btn></div> : ids.length > 1 && <p className="note">{t('Tap a photo to give it a caption or remove it. Hold and drag to change the order.')}</p>}
        <Choice label={t('Layout')} value={layout} options={[['single', t('One by one')], ['duo', t('Pairs')], ['asymmetric', t('Featured')], ['grid3', t('Grid')], ['grid4', t('Thumbnails')]]} onChange={setLayout} />
        {layout !== 'single' && layout !== 'asymmetric' && <Choice label={t('Shape')} value={(c.aspect as 'square') ?? 'square'} options={[['square', t('Square')], ['landscape', t('Landscape')], ['portrait', t('Portrait')]]} onChange={(aspect) => patch({ aspect })} />}
        {ids.length > 1 && <Choice label={t('Space between photos')} value={(c.gap as 'sm') ?? 'sm'} options={[['sm', t('Small|gap')], ['md', t('Medium')], ['lg', t('Large|gap')]]} onChange={(gap) => patch({ gap })} />}
        {field('caption', ids.length > 1 ? t('Caption for the set') : t('Caption'))}</>;
    }

    case 'text': {
      const mark = (a: string, z = a, line = false) => {
        const box = area.current!, dummy = t('text'), v = c.markdown ?? '', s = box.selectionStart, e = box.selectionEnd, at = line ? v.lastIndexOf('\n', s - 1) + 1 : s;
        const next = line ? v.slice(0, at) + a + v.slice(at) : v.slice(0, s) + a + (v.slice(s, e) || dummy) + z + v.slice(e);
        patch({ markdown: next });
        requestAnimationFrame(() => { box.focus(); line ? box.setSelectionRange(s + a.length, e + a.length) : box.setSelectionRange(s + a.length, s + a.length + (e - s || dummy.length)); });
      };
      return <><div className="format" role="toolbar" aria-label={t('Formatting')}><button type="button" onClick={() => mark('**')}><b>{t('Bold')}</b></button><button type="button" onClick={() => mark('*')}><i>{t('Italic')}</i></button><button type="button" onClick={() => mark('## ', '', true)}>{t('Title')}</button><button type="button" onClick={() => mark('- ', '', true)}>{t('List')}</button><button type="button" onClick={() => mark('[', '](https://)')}>Link</button></div>
        <Field label={t('Text')}><textarea ref={area} rows={6} value={c.markdown ?? ''} onChange={(e) => patch({ markdown: e.target.value }, 'markdown')} /></Field>
        <Choice label={t('Alignment')} value={c.align ?? 'left'} options={[['left', t('Left')], ['center', t('Centre')], ['right', t('Right')]]} onChange={(align) => patch({ align })} />
        <Choice label={t('Width on large screens')} value={(c.max_width as 'prose') ?? 'prose'} options={[['narrow', t('Narrow')], ['prose', 'Normal'], ['wide', t('Wide')]]} onChange={(max_width) => patch({ max_width })} /></>;
    }
    case 'quote': return <>{field('quote', t('Quote'), true)}{field('author', t('Who said it'))}</>;
    case 'video': return <><Btn icon="video" className="wide" onClick={() => pick('video')}>{c.asset_id ? t('Replace video') : t('Choose video')}</Btn>{field('caption', t('Caption'))}
      <Toggle label={t('Play by itself, without sound')} checked={!!c.autoplay} onChange={(autoplay) => patch({ autoplay })} />{c.autoplay && <Toggle label={t('Repeat')} checked={!!c.loop} onChange={(loop) => patch({ loop })} />}</>;
    case 'divider': return <>{field('label', t('Chapter title'), false, t('Without a title it’s just a break.'))}{!c.label && <Choice label={t('Break')} value={(c.style as 'line') === 'space' as never ? 'space' : 'line'} options={[['line', t('Line')], ['space', t('Space')]]} onChange={(style) => patch({ style })} />}</>;
    case 'spacer': return <Choice label={t('Height')} value={(c.height as 'md') ?? 'md'} options={[['sm', t('Small|height')], ['md', t('Medium|height')], ['lg', t('Large|height')]]} onChange={(height) => patch({ height })} />;

    case 'map': {
      const auto = c.mode === 'auto', chosen = c.source === 'chosen', ids = [...new Set(blocks.flatMap(blockPhotos))], total = chosen ? new Set(c.asset_ids).size : ids.length;
      const p = auto ? mapPlaces(c, ids, meta) : null, none = total - (p ? p.located + p.guessed : 0);
      const coord = (k: 'lat' | 'lng', label: string) => <Field label={label}><input inputMode="decimal" key={`${k}${c[k]}`} defaultValue={c[k] ?? ''} onBlur={(e) => { const v = e.target.value.trim().replace(',', '.'), n = Number(v); if (v === String(c[k] ?? '')) return; if (!v) patch({ [k]: null }); else if (Number.isFinite(n) && Math.abs(n) <= (k === 'lat' ? 90 : 180)) patch({ [k]: n, map_center: undefined }); else toast(t('Invalid coordinate')); }} /></Field>;
      const fromStory = () => (ids.some((x) => meta[x]?.lat != null) ? patch({ mode: 'auto', source: 'story', map_center: undefined }) : toast(t('The photos in this story have no location')));
      return <>
        <Choice label={t('Show')} value={auto ? 'auto' : 'manual'} options={[['manual', t('One place')], ['auto', t('Where the photos were taken')]]} onChange={(mode) => (mode === 'manual' ? patch({ mode, map_center: undefined }) : chosen ? patch({ mode, map_center: undefined }) : fromStory())} />
        {p ? <>
          <Choice label={t('Photos')} value={chosen ? 'chosen' : 'story'} options={[['story', t('All in the story')], ['chosen', t('Only the ones I choose')]]} onChange={(v) => (v === 'story' ? fromStory() : pick('map'))} />
          {chosen && <Btn icon="photo" className="wide" onClick={() => pick('map')}>{t('Choose other photos')}</Btn>}
          <p className="note">{[t(p.located === 1 ? '{places}. {n} of {photos} has a location.' : '{places}. {n} of {photos} have a location.', { places: count(p.places.length, 'place'), n: p.located, photos: count(total, 'photo') }),
            p.guessed > 0 && t(p.guessed === 1 ? 'One more uses the place of the closest photo in time, up to 3 hours apart.' : '{n} more use the place of the closest photo in time, up to 3 hours apart.', { n: p.guessed }),
            none > 0 && t(none === 1 ? '1 is left out.' : '{n} are left out.', { n: none }), !chosen && t('Photos you add to the story are included automatically.')].filter(Boolean).join(' ')}</p>
          <Choice label={t('Join nearby points')} value={c.detail ?? 'area'} options={[['exact', t('A little')], ['area', t('By area')], ['town', t('By town')]]} onChange={(detail) => patch({ detail, map_center: undefined })} />
          <p className="note">{c.detail === 'exact' ? t('People who see the story will know the exact places, to within about 100 metres.') : c.detail === 'town' ? t('One point every 9 km at least. Good for long trips.') : t('One point every 1.5 km at least. Doesn’t reveal addresses.')} {t('In any case, the map joins points that don’t fit on the screen and separates them as you zoom in.')}</p>
          <Toggle label={t('Connect the places with a line')} checked={!!c.show_route} onChange={(show_route) => patch({ show_route })} />
          {c.show_route && <Field label={t('Line colour')} hint={c.route_color ? undefined : t('Until you choose one, it uses the theme’s accent colour.')}><input type="color" value={c.route_color || '#1f3bff'} onChange={(e) => patch({ route_color: e.target.value }, 'route')} /></Field>}</>
          : <><p className="note">{t('Tap the map to place the pin. You can also drag it.')}</p>{field('label', t('Name of the place'))}<div className="pair">{coord('lat', 'Latitude')}{coord('lng', 'Longitude')}</div></>}
        {c.map_center && <Btn onClick={() => patch({ map_center: undefined })}>{auto ? t('Show all points') : t('Centre on the pin')}</Btn>}
        <Choice label={t('Style')} value={(c.skin as 'standard') ?? 'standard'} options={[['standard', t('Streets')], ['memoire', t('Warm')], ['ghost', t('Subtle')], ['noite', t('Night')]]} onChange={(skin) => patch({ skin })} /></>;
    }
  }
}

const PARTS: [keyof Tone & ('bg' | 'title' | 'ink' | 'accent'), string][] = [['bg', t('Background')], ['title', t('Titles')], ['ink', t('Text')], ['accent', t('Accent')]];
const readable = (t: Tone): Tone => ({ bg: t.bg, ink: legible(t.ink, t.bg, 4.5), title: legible(t.title ?? t.ink, t.bg, 3), accent: legible(t.accent, t.bg, 3) });
const hard = (t: Tone) => contrast(t.ink, t.bg) < 4.5 || contrast(t.title ?? t.ink, t.bg) < 3 || contrast(t.accent, t.bg) < 3;

function OwnColours({ theme, onChange }: { theme: ThemeConfig; onChange: (t: Tone[]) => void }) {
  const all = theme.tones!, route = theme.id === 'percurso', tones = route ? all.slice(0, 1) : all;
  const put = (i: number, c: Partial<Tone>) => onChange(all.map((t, n) => (n === i ? { ...t, ...c } : t)));
  return <><p className="note">{route ? t('Route uses a single set of colours.') : tones.length > 1 ? t('Chapters use these sets in turn, in the order they’re in.') : t('All chapters use these colours. Add another set to alternate between them.')}</p>
    {tones.map((x, i) => <fieldset className="tone" key={i}><legend className="sr">{t('Set {n}', { n: i + 1 })}</legend>
      <div className="tone-look" style={{ background: x.bg, color: x.ink }} aria-hidden="true"><strong style={{ color: x.title }}>{t('Title')}</strong><span>{t('Text')}</span><b style={{ background: x.accent }} /></div>
      <div className="tone-parts">{PARTS.map(([k, name]) => <label key={k}><input type="color" aria-label={t('{part}, set {n}', { part: name, n: i + 1 })} value={x[k] ?? x.ink} onChange={(e) => put(i, { [k]: e.target.value })} /><span>{name}</span></label>)}</div>
      {hard(x) && <div className="tone-warn"><span>{t('Some of the text is hard to read on this background.')}</span><Btn onClick={() => put(i, readable(x))}>{t('Fix')}</Btn></div>}
      {tones.length > 1 && <Btn icon="trash" kind="plain" label={t('Remove set {n}', { n: i + 1 })} onClick={() => onChange(all.filter((_, n) => n !== i))} />}</fieldset>)}
    {!route && tones.length < MAX_TONES && <Btn icon="plus" className="wide" onClick={() => { const { bg, ink, accent, title } = tones.at(-1)!; onChange([...all, { bg: ink, ink: bg, title: bg, accent: legible(title === ink ? accent : title ?? accent, ink, 4.5) }]); }}>{t('Add a set of colours')}</Btn>}</>;
}

export function ThemePanel({ raw, blocks, meta, onChange }: { raw: unknown; blocks: Block[]; meta: MetaMap; onChange: (t: ThemeConfig) => void }) {
  const cur = readTheme(raw), own = cur.palette === 'custom';
  const start = async () => {
    if (cur.tones && !await confirm({ title: t('Start from these colours?'), text: t('They will replace the ones you had customised in this story.'), action: t('Replace|colours') })) return;
    onChange({ id: cur.id, palette: 'custom', accent: null, tones: ownTones(cur, chapters(blocks, meta, cur).map((c) => c.color)) });
  };
  const dots = (tones: Tone[]) => tones.slice(0, 3).map((x, i) => <i key={i} style={{ background: x.bg, color: x.accent }} />);
  return <>
    <fieldset className="themes"><legend>{t('Theme')}</legend>{THEMES.map((x) => <label key={x.id}><input type="radio" name="theme" checked={cur.id === x.id} onChange={() => onChange({ ...cur, id: x.id })} /><span className={`mini-theme m-${x.id}`} aria-hidden="true"><i /><b>Aa</b></span><strong>{x.name}</strong></label>)}<p className="note">{THEMES.find((x) => x.id === cur.id)!.text}</p></fieldset>
    <fieldset className="palettes"><legend>{t('Colours')}</legend>{Object.entries(PALETTES).map(([id, p]) => <label key={id}><input type="radio" name="palette" checked={cur.palette === id} onChange={() => onChange({ ...cur, palette: id })} /><span>{p.tones.length ? dots(p.tones) : <Icon name="palette" />}{id === 'auto' ? (cur.id === 'ecra' || cur.id === 'revista' ? t('From the photos') : t('From the theme')) : p.name}</span></label>)}
      {cur.tones && <label><input type="radio" name="palette" checked={own} onChange={() => onChange({ ...cur, palette: 'custom' })} /><span>{dots(cur.tones)}{t('My colours')}</span></label>}</fieldset>
    {own ? <OwnColours theme={cur} onChange={(tones) => onChange({ ...cur, tones })} /> : <>
      <Btn icon="palette" className="wide" onClick={start}>{t('Customise these colours')}</Btn>
      <div className="pair"><Field label={t('Change only the accent')}><input type="color" value={cur.accent || '#ffc928'} onChange={(e) => onChange({ ...cur, accent: e.target.value })} /></Field>{cur.accent && <Btn onClick={() => onChange({ ...cur, accent: null })}>{t('Automatic')}</Btn>}</div></>}</>;
}
