import { useMemo, useState } from 'react';
import { libraryMedia, plural, useLoad } from '../lib/api.ts';
import type { Album, Contribution, LibAsset } from '../lib/types.ts';
import { Btn, Failed, Icon, Loading, Sheet, Toggle } from '../ui.tsx';

function AlbumList({ onPick, chosen }: { onPick: (a: Album) => void; chosen?: string[] }) {
  const [q, setQ] = useState(''), [shared, setShared] = useState(false), { data, error, reload } = useLoad<Album[]>(`/immich/albums${shared ? '?shared=true' : ''}`);
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), list = data?.filter((a) => norm(a.name).includes(norm(q)));
  return <><input type="search" placeholder="Procurar álbum" aria-label="Procurar álbum" value={q} onChange={(e) => setQ(e.target.value)} /><Toggle label="Mostrar só álbuns partilhados" checked={shared} onChange={setShared} />
    {error ? <Failed text={error.message} retry={reload} /> : !list ? <Loading /> : !list.length ? <p className="note">Nenhum álbum encontrado.</p> : <div className="albums">{list.map((a) => <button type="button" key={a.id} aria-pressed={chosen ? chosen.includes(a.id) : undefined} onClick={() => onPick(a)}>
      <span className="pic">{a.cover ? <img src={libraryMedia.thumb(a.cover)} alt="" loading="lazy" /> : <Icon name="album" />}{chosen?.includes(a.id) && <b><Icon name="check" size={18} /></b>}</span><strong>{a.name}</strong><small>{a.count}</small></button>)}</div>}</>;
}

export function AlbumImporter({ onClose, onImport }: { onClose: () => void; onImport: (ids: string[]) => Promise<void> }) {
  const [ids, setIds] = useState<string[]>([]), [busy, setBusy] = useState(false);
  return <Sheet full title="Importar álbuns" onClose={onClose} foot={<Btn kind="main" busy={busy} disabled={!ids.length} onClick={async () => { setBusy(true); try { await onImport(ids); } finally { setBusy(false); } }}>{busy ? 'A montar a story' : ids.length ? `Importar ${plural(ids.length, 'álbum', 'álbuns')}` : 'Importar'}</Btn>}>
    <p className="note">As fotos entram organizadas por dia e por lugar. Depois mudas o que quiseres.</p><AlbumList chosen={ids} onPick={(a) => setIds((l) => (l.includes(a.id) ? l.filter((x) => x !== a.id) : [...l, a.id]))} /></Sheet>;
}

export function AssetGrid({ assets, chosen, onToggle }: { assets: LibAsset[]; chosen: string[]; onToggle: (id: string) => void }) {
  const order = useMemo(() => new Map(chosen.map((id, i) => [id, i + 1])), [chosen]);
  return <div className="asset-grid">{assets.map((a) => { const n = order.get(a.id); return <button type="button" key={a.id} aria-pressed={!!n} aria-label={`${a.type === 'VIDEO' ? 'Vídeo' : 'Foto'}${a.at ? ` de ${a.at.slice(0, 10)}` : ''}`} onClick={() => onToggle(a.id)}>
    <img src={libraryMedia.thumb(a.id)} alt="" loading="lazy" decoding="async" />{a.type === 'VIDEO' && <i><Icon name="video" size={16} fill /></i>}{a.favorite && <i className="fav"><Icon name="heart" size={16} fill /></i>}{n && <b>{n}</b>}</button>; })}</div>;
}

type Source = 'albums' | 'people' | 'loose' | 'contrib';
type Props = { title: string; storyId: string; type?: 'IMAGE' | 'VIDEO'; single?: boolean; used?: Set<string>; onClose: () => void; onDone: (ids: string[]) => void };
export function AssetPicker({ title, storyId, type, single, used, onClose, onDone }: Props) {
  const [source, setSource] = useState<Source>('albums'), [album, setAlbum] = useState<{ id: string; name: string } | null>(null), [chosen, setChosen] = useState<string[]>([]), [kind, setKind] = useState<'' | 'IMAGE' | 'VIDEO'>(type ?? ''), [hideUsed, setHideUsed] = useState(false);
  const people = useLoad<{ id: string; name: string }[]>(source === 'people' ? '/immich/people' : null);
  const url = source === 'loose' ? `/immich/loose${kind ? `?type=${kind}` : ''}` : source === 'contrib' ? `/stories/${storyId}/contributions?status=approved` : album ? `/immich/${source === 'people' ? 'people' : 'albums'}/${album.id}/assets` : null;
  const { data, error, reload } = useLoad<(LibAsset | Contribution)[]>(url);
  const assets = useMemo(() => (data ?? []).flatMap((x): LibAsset[] => ('immich_asset_id' in x ? (x.immich_asset_id ? [{ id: x.immich_asset_id, type: x.mime_type.startsWith('video') ? 'VIDEO' : 'IMAGE', at: null }] : []) : [x])).filter((a) => (!kind || a.type === kind) && !(hideUsed && used?.has(a.id))), [data, kind, hideUsed, used]);
  const toggle = (id: string) => (single ? onDone([id]) : setChosen((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id])));
  const all = assets.length > 0 && assets.every((a) => chosen.includes(a.id));
  const pick = (s: Source) => { setSource(s); setAlbum(null); };
  return <Sheet full title={title} onClose={onClose} head={<div className="switch" role="tablist">{([['albums', 'Álbuns'], ['people', 'Pessoas'], ['loose', 'Sem álbum'], ['contrib', 'Enviadas']] as const).map(([k, t]) => <button type="button" role="tab" key={k} aria-selected={source === k} onClick={() => pick(k)}>{t}</button>)}</div>}
    foot={single ? undefined : <><Btn disabled={!assets.length} onClick={() => setChosen((l) => (all ? l.filter((x) => !assets.some((a) => a.id === x)) : [...new Set([...l, ...assets.map((a) => a.id)])]))}>{all ? 'Nenhuma' : 'Todas'}</Btn><Btn kind="main" disabled={!chosen.length} onClick={() => onDone(chosen)}>{chosen.length ? `Juntar ${chosen.length}` : 'Juntar'}</Btn></>}>
    {source === 'albums' && !album ? <AlbumList onPick={setAlbum} /> : source === 'people' && !album ? (people.error ? <Failed text={people.error.message} retry={people.reload} /> : !people.data ? <Loading /> : <div className="people">{people.data.map((p) => <button type="button" key={p.id} onClick={() => setAlbum({ id: p.id, name: p.name || 'Sem nome' })}><img src={`/api/immich/people/${p.id}/thumb`} alt="" loading="lazy" /><span>{p.name || 'Sem nome'}</span></button>)}</div>) : <>
      <div className="picker-tools">{album && <Btn icon="back" onClick={() => setAlbum(null)}>{album.name}</Btn>}{!type && <select aria-label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="">Fotos e vídeos</option><option value="IMAGE">Só fotos</option><option value="VIDEO">Só vídeos</option></select>}{!!used?.size && <label className="mini"><input type="checkbox" checked={hideUsed} onChange={(e) => setHideUsed(e.target.checked)} />Esconder as já usadas</label>}</div>
      {error ? <Failed text={error.message} retry={reload} /> : !data ? <Loading /> : !assets.length ? <p className="note">{type === 'VIDEO' ? 'Não há vídeos aqui.' : 'Não há fotos aqui.'}</p> : <AssetGrid assets={assets} chosen={chosen} onToggle={toggle} />}</>}
  </Sheet>;
}
