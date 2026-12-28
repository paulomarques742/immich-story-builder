import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useRef, useState } from 'react';
import { mapPlaces } from '../../../server/src/lib/places.ts';
import { libraryMedia, plural } from '../lib/api.ts';
import { contrast, legible, MAX_TONES, ownTones, PALETTES, readTheme, THEMES } from '../lib/theme.ts';
import type { Block, BlockType, Content, MetaMap, ThemeConfig, Tone } from '../lib/types.ts';
import { gridLayout } from '../story/Blocks.tsx';
import { blockPhotos, chapters } from '../story/model.ts';
import { Btn, Choice, confirm, Field, Icon, Toggle, toast } from '../ui.tsx';

export const TYPES: Record<BlockType, { name: string; icon: string; text: string }> = {
  hero: { name: 'Abertura', icon: 'hero', text: 'Foto grande com título' }, grid: { name: 'Fotos', icon: 'grid', text: 'Uma ou várias' }, text: { name: 'Texto', icon: 'text', text: 'Parágrafos, listas, links' },
  divider: { name: 'Capítulo', icon: 'divider', text: 'Título que abre uma parte nova' }, quote: { name: 'Citação', icon: 'quote', text: 'Uma frase em destaque' }, map: { name: 'Mapa', icon: 'map', text: 'Um lugar ou o percurso' },
  video: { name: 'Vídeo', icon: 'video', text: 'Um vídeo do Immich' }, spacer: { name: 'Espaço', icon: 'height', text: 'Respiro entre blocos' },
};
export const useDragSensors = () => useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

function Tile({ id, active, onClick }: { id: string; active: boolean; onClick: () => void }) {
  const s = useSortable({ id });
  return <button type="button" ref={s.setNodeRef} style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition, zIndex: s.isDragging ? 2 : undefined }} {...s.attributes} {...s.listeners} aria-pressed={active} aria-label="Foto, arrasta para mudar a ordem" onClick={onClick}><img src={libraryMedia.thumb(id)} alt="" draggable={false} /></button>;
}

type Props = { block: Block; blocks: Block[]; meta: MetaMap; patch: (c: Partial<Content>, key?: string) => void; pick: (kind: 'photos' | 'photo' | 'video' | 'map') => void };
export function BlockPanel({ block, blocks, meta, patch, pick }: Props) {
  const c = block.content, [sel, setSel] = useState<string | null>(null), sensors = useDragSensors(), area = useRef<HTMLTextAreaElement>(null);
  const field = (k: 'title' | 'caption' | 'eyebrow' | 'author' | 'label' | 'quote', label: string, long?: boolean, hint?: string) => <Field label={label} hint={hint}>{long ? <textarea rows={2} value={c[k] ?? ''} onChange={(e) => patch({ [k]: e.target.value }, k)} /> : <input value={c[k] ?? ''} onChange={(e) => patch({ [k]: e.target.value }, k)} />}</Field>;

  switch (block.type) {
    case 'hero': return <>
      <Btn icon="photo" className="wide" onClick={() => pick('photo')}>{c.asset_id ? 'Trocar foto' : 'Escolher foto'}</Btn>
      {field('title', 'Título', false, block === blocks[0] ? 'Vazio usa o título da story.' : undefined)}{field('caption', 'Subtítulo')}{field('eyebrow', 'Linha por cima do título')}
      <Choice label="Altura" value={(c.height as 'full') ?? 'full'} options={[['full', 'Ecrã inteiro'], ['half', 'Média'], ['medium', 'Baixa']]} onChange={(height) => patch({ height })} />
      <Toggle label="Escurecer sempre a base da foto" checked={!!c.overlay} onChange={(overlay) => patch({ overlay })} /></>;

    case 'grid': {
      const ids = c.asset_ids ?? [], cur = sel && ids.includes(sel) ? sel : null, layout = ids.length ? gridLayout(c) : 'grid3';
      const setLayout = (l: typeof layout) => patch({ single: { columns: 1, layout: undefined }, duo: { columns: 2, layout: 'duo' }, asymmetric: { columns: 2, layout: 'asymmetric' }, grid3: { columns: 3, layout: undefined }, grid4: { columns: 4, layout: undefined } }[l]);
      const end = ({ active, over }: DragEndEvent) => { if (over && over.id !== active.id) patch({ asset_ids: arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))) }); };
      const drop = (id: string) => { const captions = { ...c.captions }; delete captions[id]; patch({ asset_ids: ids.filter((x) => x !== id), captions }); setSel(null); };
      return <>
        <Btn icon="plus" className="wide" onClick={() => pick('photos')}>Juntar fotos</Btn>
        {ids.length > 0 && <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}><SortableContext items={ids} strategy={rectSortingStrategy}><div className="tiles">{ids.map((id) => <Tile key={id} id={id} active={cur === id} onClick={() => setSel(cur === id ? null : id)} />)}</div></SortableContext></DndContext>}
        {cur ? <div className="tile-edit"><Field label="Legenda desta foto"><input value={c.captions?.[cur] ?? ''} onChange={(e) => patch({ captions: { ...c.captions, [cur]: e.target.value } }, `cap-${cur}`)} /></Field><Btn icon="trash" onClick={() => drop(cur)}>Retirar foto</Btn></div> : ids.length > 1 && <p className="note">Toca numa foto para lhe pôr legenda ou a retirar. Segura e arrasta para mudar a ordem.</p>}
        <Choice label="Disposição" value={layout} options={[['single', 'Uma a uma'], ['duo', 'Pares'], ['asymmetric', 'Destaque'], ['grid3', 'Grelha'], ['grid4', 'Miniaturas']]} onChange={setLayout} />
        {layout !== 'single' && layout !== 'asymmetric' && <Choice label="Formato" value={(c.aspect as 'square') ?? 'square'} options={[['square', 'Quadrado'], ['landscape', 'Deitado'], ['portrait', 'Ao alto']]} onChange={(aspect) => patch({ aspect })} />}
        {ids.length > 1 && <Choice label="Espaço entre fotos" value={(c.gap as 'sm') ?? 'sm'} options={[['sm', 'Pouco'], ['md', 'Médio'], ['lg', 'Muito']]} onChange={(gap) => patch({ gap })} />}
        {field('caption', ids.length > 1 ? 'Legenda do conjunto' : 'Legenda')}</>;
    }

    case 'text': {
      const mark = (a: string, z = a, line = false) => {
        const t = area.current!, v = c.markdown ?? '', s = t.selectionStart, e = t.selectionEnd, at = line ? v.lastIndexOf('\n', s - 1) + 1 : s;
        const next = line ? v.slice(0, at) + a + v.slice(at) : v.slice(0, s) + a + (v.slice(s, e) || 'texto') + z + v.slice(e);
        patch({ markdown: next });
        requestAnimationFrame(() => { t.focus(); line ? t.setSelectionRange(s + a.length, e + a.length) : t.setSelectionRange(s + a.length, s + a.length + (e - s || 5)); });
      };
      return <><div className="format" role="toolbar" aria-label="Formatação"><button type="button" onClick={() => mark('**')}><b>Negrito</b></button><button type="button" onClick={() => mark('*')}><i>Itálico</i></button><button type="button" onClick={() => mark('## ', '', true)}>Título</button><button type="button" onClick={() => mark('- ', '', true)}>Lista</button><button type="button" onClick={() => mark('[', '](https://)')}>Link</button></div>
        <Field label="Texto"><textarea ref={area} rows={6} value={c.markdown ?? ''} onChange={(e) => patch({ markdown: e.target.value }, 'markdown')} /></Field>
        <Choice label="Alinhamento" value={c.align ?? 'left'} options={[['left', 'Esquerda'], ['center', 'Centro'], ['right', 'Direita']]} onChange={(align) => patch({ align })} />
        <Choice label="Largura em ecrãs grandes" value={(c.max_width as 'prose') ?? 'prose'} options={[['narrow', 'Estreita'], ['prose', 'Normal'], ['wide', 'Larga']]} onChange={(max_width) => patch({ max_width })} /></>;
    }
    case 'quote': return <>{field('quote', 'Citação', true)}{field('author', 'Quem disse')}</>;
    case 'video': return <><Btn icon="video" className="wide" onClick={() => pick('video')}>{c.asset_id ? 'Trocar vídeo' : 'Escolher vídeo'}</Btn>{field('caption', 'Legenda')}
      <Toggle label="Começar sozinho, sem som" checked={!!c.autoplay} onChange={(autoplay) => patch({ autoplay })} />{c.autoplay && <Toggle label="Repetir" checked={!!c.loop} onChange={(loop) => patch({ loop })} />}</>;
    case 'divider': return <>{field('label', 'Título do capítulo', false, 'Sem título fica só uma separação.')}{!c.label && <Choice label="Separação" value={(c.style as 'line') === 'space' as never ? 'space' : 'line'} options={[['line', 'Linha'], ['space', 'Espaço']]} onChange={(style) => patch({ style })} />}</>;
    case 'spacer': return <Choice label="Altura" value={(c.height as 'md') ?? 'md'} options={[['sm', 'Pequena'], ['md', 'Média'], ['lg', 'Grande']]} onChange={(height) => patch({ height })} />;

    case 'map': {
      const auto = c.mode === 'auto', chosen = c.source === 'chosen', ids = [...new Set(blocks.flatMap(blockPhotos))], total = chosen ? new Set(c.asset_ids).size : ids.length;
      const p = auto ? mapPlaces(c, ids, meta) : null, none = total - (p ? p.located + p.guessed : 0);
      const coord = (k: 'lat' | 'lng', label: string) => <Field label={label}><input inputMode="decimal" key={`${k}${c[k]}`} defaultValue={c[k] ?? ''} onBlur={(e) => { const v = e.target.value.trim().replace(',', '.'), n = Number(v); if (v === String(c[k] ?? '')) return; if (!v) patch({ [k]: null }); else if (Number.isFinite(n) && Math.abs(n) <= (k === 'lat' ? 90 : 180)) patch({ [k]: n, map_center: undefined }); else toast('Coordenada inválida'); }} /></Field>;
      const fromStory = () => (ids.some((x) => meta[x]?.lat != null) ? patch({ mode: 'auto', source: 'story', map_center: undefined }) : toast('As fotos desta story não têm localização'));
      return <>
        <Choice label="Mostrar" value={auto ? 'auto' : 'manual'} options={[['manual', 'Um lugar'], ['auto', 'Onde as fotos foram tiradas']]} onChange={(mode) => (mode === 'manual' ? patch({ mode, map_center: undefined }) : chosen ? patch({ mode, map_center: undefined }) : fromStory())} />
        {p ? <>
          <Choice label="Fotos" value={chosen ? 'chosen' : 'story'} options={[['story', 'Todas da story'], ['chosen', 'Só as que escolher']]} onChange={(v) => (v === 'story' ? fromStory() : pick('map'))} />
          {chosen && <Btn icon="photo" className="wide" onClick={() => pick('map')}>Escolher outras fotos</Btn>}
          <p className="note">{plural(p.places.length, 'lugar', 'lugares')}. {p.located} de {plural(total, 'foto', 'fotos')} {p.located === 1 ? 'tem' : 'têm'} localização.{p.guessed > 0 && ` ${p.guessed === 1 ? 'Outra conta' : `Outras ${p.guessed} contam`} no lugar da foto mais próxima no tempo, até 3 horas.`}{none > 0 && ` ${none === 1 ? 'Fica 1' : `Ficam ${none}`} de fora.`}{!chosen && ' As fotos que juntares à story entram sozinhas.'}</p>
          <Choice label="Juntar pontos próximos" value={c.detail ?? 'area'} options={[['exact', 'Pouco'], ['area', 'Por zona'], ['town', 'Por localidade']]} onChange={(detail) => patch({ detail, map_center: undefined })} />
          <p className="note">{c.detail === 'exact' ? 'Quem vê a story fica a saber os lugares exactos, com cerca de 100 metros de erro.' : c.detail === 'town' ? 'Um ponto a cada 9 km, no mínimo. Bom para viagens grandes.' : 'Um ponto a cada 1,5 km, no mínimo. Não revela moradas.'} Em qualquer dos casos, o mapa junta os pontos que não cabem no ecrã e separa-os ao aproximar.</p>
          <Toggle label="Ligar os lugares com uma linha" checked={!!c.show_route} onChange={(show_route) => patch({ show_route })} />
          {c.show_route && <Field label="Cor da linha" hint={c.route_color ? undefined : 'Enquanto não escolheres, usa a cor de destaque do tema.'}><input type="color" value={c.route_color || '#1f3bff'} onChange={(e) => patch({ route_color: e.target.value }, 'route')} /></Field>}</>
          : <><p className="note">Toca no mapa para pôr o pino. Também o podes arrastar.</p>{field('label', 'Nome do lugar')}<div className="pair">{coord('lat', 'Latitude')}{coord('lng', 'Longitude')}</div></>}
        {c.map_center && <Btn onClick={() => patch({ map_center: undefined })}>{auto ? 'Mostrar todos os pontos' : 'Centrar no pino'}</Btn>}
        <Choice label="Estilo" value={(c.skin as 'standard') ?? 'standard'} options={[['standard', 'Ruas'], ['memoire', 'Quente'], ['ghost', 'Discreto'], ['noite', 'Noite']]} onChange={(skin) => patch({ skin })} /></>;
    }
  }
}

const PARTS: [keyof Tone & ('bg' | 'title' | 'ink' | 'accent'), string][] = [['bg', 'Fundo'], ['title', 'Títulos'], ['ink', 'Texto'], ['accent', 'Destaque']];
const readable = (t: Tone): Tone => ({ bg: t.bg, ink: legible(t.ink, t.bg, 4.5), title: legible(t.title ?? t.ink, t.bg, 3), accent: legible(t.accent, t.bg, 3) });
const hard = (t: Tone) => contrast(t.ink, t.bg) < 4.5 || contrast(t.title ?? t.ink, t.bg) < 3 || contrast(t.accent, t.bg) < 3;

function OwnColours({ theme, onChange }: { theme: ThemeConfig; onChange: (t: Tone[]) => void }) {
  const all = theme.tones!, route = theme.id === 'percurso', tones = route ? all.slice(0, 1) : all;
  const put = (i: number, c: Partial<Tone>) => onChange(all.map((t, n) => (n === i ? { ...t, ...c } : t)));
  return <><p className="note">{route ? 'O Percurso usa um só conjunto de cores.' : tones.length > 1 ? 'Os capítulos usam estes conjuntos à vez, pela ordem em que estão.' : 'Todos os capítulos usam estas cores. Junta outro conjunto para irem alternando.'}</p>
    {tones.map((t, i) => <fieldset className="tone" key={i}><legend className="sr">Conjunto {i + 1}</legend>
      <div className="tone-look" style={{ background: t.bg, color: t.ink }} aria-hidden="true"><strong style={{ color: t.title }}>Título</strong><span>Texto</span><b style={{ background: t.accent }} /></div>
      <div className="tone-parts">{PARTS.map(([k, name]) => <label key={k}><input type="color" aria-label={`${name}, conjunto ${i + 1}`} value={t[k] ?? t.ink} onChange={(e) => put(i, { [k]: e.target.value })} /><span>{name}</span></label>)}</div>
      {hard(t) && <div className="tone-warn"><span>Há letras difíceis de ler sobre este fundo.</span><Btn onClick={() => put(i, readable(t))}>Corrigir</Btn></div>}
      {tones.length > 1 && <Btn icon="trash" kind="plain" label={`Retirar conjunto ${i + 1}`} onClick={() => onChange(all.filter((_, n) => n !== i))} />}</fieldset>)}
    {!route && tones.length < MAX_TONES && <Btn icon="plus" className="wide" onClick={() => { const { bg, ink, accent, title } = tones.at(-1)!; onChange([...all, { bg: ink, ink: bg, title: bg, accent: legible(title === ink ? accent : title ?? accent, ink, 4.5) }]); }}>Juntar conjunto de cores</Btn>}</>;
}

export function ThemePanel({ raw, blocks, meta, onChange }: { raw: unknown; blocks: Block[]; meta: MetaMap; onChange: (t: ThemeConfig) => void }) {
  const t = readTheme(raw), own = t.palette === 'custom';
  const start = async () => {
    if (t.tones && !await confirm({ title: 'Partir destas cores?', text: 'Substituem as que já tinhas personalizado nesta story.', action: 'Substituir' })) return;
    onChange({ id: t.id, palette: 'custom', accent: null, tones: ownTones(t, chapters(blocks, meta, t).map((c) => c.color)) });
  };
  const dots = (tones: Tone[]) => tones.slice(0, 3).map((x, i) => <i key={i} style={{ background: x.bg, color: x.accent }} />);
  return <>
    <fieldset className="themes"><legend>Tema</legend>{THEMES.map((x) => <label key={x.id}><input type="radio" name="theme" checked={t.id === x.id} onChange={() => onChange({ ...t, id: x.id })} /><span className={`mini-theme m-${x.id}`} aria-hidden="true"><i /><b>Aa</b></span><strong>{x.name}</strong></label>)}<p className="note">{THEMES.find((x) => x.id === t.id)!.text}</p></fieldset>
    <fieldset className="palettes"><legend>Cores</legend>{Object.entries(PALETTES).map(([id, p]) => <label key={id}><input type="radio" name="palette" checked={t.palette === id} onChange={() => onChange({ ...t, palette: id })} /><span>{p.tones.length ? dots(p.tones) : <Icon name="palette" />}{id === 'auto' ? (t.id === 'ecra' || t.id === 'revista' ? 'Das fotos' : 'Do tema') : p.name}</span></label>)}
      {t.tones && <label><input type="radio" name="palette" checked={own} onChange={() => onChange({ ...t, palette: 'custom' })} /><span>{dots(t.tones)}As minhas</span></label>}</fieldset>
    {own ? <OwnColours theme={t} onChange={(tones) => onChange({ ...t, tones })} /> : <>
      <Btn icon="palette" className="wide" onClick={start}>Personalizar estas cores</Btn>
      <div className="pair"><Field label="Mudar só o destaque"><input type="color" value={t.accent || '#ffc928'} onChange={(e) => onChange({ ...t, accent: e.target.value })} /></Field>{t.accent && <Btn onClick={() => onChange({ ...t, accent: null })}>Automática</Btn>}</div></>}</>;
}
