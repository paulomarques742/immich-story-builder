import { useMemo, useState } from 'react';
import { libraryMedia, useLoad } from '../lib/api.ts';
import type { Album, Contribution, LibAsset } from '../lib/types.ts';
import { Btn, Failed, Icon, Loading, Sheet, Toggle } from '../ui.tsx';
import { count, t } from '../lib/i18n.ts';

function AlbumList({ onPick, chosen }: { onPick: (a: Album) => void; chosen?: string[] }) {
  const [q, setQ] = useState(''), [shared, setShared] = useState(false), { data, error, reload } = useLoad<Album[]>(`/immich/albums${shared ? '?shared=true' : ''}`);
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), list = data?.filter((a) => norm(a.name).includes(norm(q)));
  return <><input type="search" placeholder={t('Search albums')} aria-label={t('Search albums')} value={q} onChange={(e) => setQ(e.target.value)} /><Toggle label={t('Show only shared albums')} checked={shared} onChange={setShared} />
    {error ? <Failed text={error.message} retry={reload} /> : !list ? <Loading /> : !list.length ? <p className="note">{t('No albums found.')}</p> : <div className="albums">{list.map((a) => <button type="button" key={a.id} aria-pressed={chosen ? chosen.includes(a.id) : undefined} onClick={() => onPick(a)}>
      <span className="pic">{a.cover ? <img src={libraryMedia.thumb(a.cover)} alt="" loading="lazy" /> : <Icon name="album" />}{chosen?.includes(a.id) && <b><Icon name="check" size={18} /></b>}</span><strong>{a.name}</strong><small>{a.count}</small></button>)}</div>}</>;
}

export function AlbumImporter({ onClose, onImport }: { onClose: () => void; onImport: (ids: string[]) => Promise<void> }) {
  const [ids, setIds] = useState<string[]>([]), [busy, setBusy] = useState(false);
  return <Sheet full title={t('Import albums')} onClose={onClose} foot={<Btn kind="main" busy={busy} disabled={!ids.length} onClick={async () => { setBusy(true); try { await onImport(ids); } finally { setBusy(false); } }}>{busy ? t('Building the story') : ids.length ? t('Import {albums}', { albums: count(ids.length, 'album') }) : t('Import')}</Btn>}>
    <p className="note">{t('Photos come in arranged by day and place. You can change anything afterwards.')}</p><AlbumList chosen={ids} onPick={(a) => setIds((l) => (l.includes(a.id) ? l.filter((x) => x !== a.id) : [...l, a.id]))} /></Sheet>;
}

export function AssetGrid({ assets, chosen, onToggle }: { assets: LibAsset[]; chosen: string[]; onToggle: (id: string) => void }) {
  const order = useMemo(() => new Map(chosen.map((id, i) => [id, i + 1])), [chosen]);
  return <div className="asset-grid">{assets.map((a) => { const n = order.get(a.id); return <button type="button" key={a.id} aria-pressed={!!n} aria-label={a.at ? t(a.type === 'VIDEO' ? 'Video from {date}' : 'Photo from {date}', { date: a.at.slice(0, 10) }) : t(a.type === 'VIDEO' ? 'Video' : 'Photo')} onClick={() => onToggle(a.id)}>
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
  return <Sheet full title={title} onClose={onClose} head={<div className="switch" role="tablist">{([['albums', t('Albums')], ['people', t('People')], ['loose', t('No album')], ['contrib', t('Guests')]] as const).map(([k, name]) => <button type="button" role="tab" key={k} aria-selected={source === k} onClick={() => pick(k)}>{name}</button>)}</div>}
    foot={single ? undefined : <><Btn disabled={!assets.length} onClick={() => setChosen((l) => (all ? l.filter((x) => !assets.some((a) => a.id === x)) : [...new Set([...l, ...assets.map((a) => a.id)])]))}>{all ? t('None') : t('All')}</Btn><Btn kind="main" disabled={!chosen.length} onClick={() => onDone(chosen)}>{chosen.length ? t('Add {n}', { n: chosen.length }) : t('Add')}</Btn></>}>
    {source === 'albums' && !album ? <AlbumList onPick={setAlbum} /> : source === 'people' && !album ? (people.error ? <Failed text={people.error.message} retry={people.reload} /> : !people.data ? <Loading /> : <div className="people">{people.data.map((p) => <button type="button" key={p.id} onClick={() => setAlbum({ id: p.id, name: p.name || t('No name') })}><img src={`/api/immich/people/${p.id}/thumb`} alt="" loading="lazy" /><span>{p.name || t('No name')}</span></button>)}</div>) : <>
      <div className="picker-tools">{album && <Btn icon="back" onClick={() => setAlbum(null)}>{album.name}</Btn>}{!type && <select aria-label={t('Type')} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="">{t('Photos and videos')}</option><option value="IMAGE">{t('Photos only')}</option><option value="VIDEO">{t('Videos only')}</option></select>}{!!used?.size && <label className="mini"><input type="checkbox" checked={hideUsed} onChange={(e) => setHideUsed(e.target.checked)} />{t('Hide the ones already used')}</label>}</div>
      {error ? <Failed text={error.message} retry={reload} /> : !data ? <Loading /> : !assets.length ? <p className="note">{type === 'VIDEO' ? t('There are no videos here.') : t('There are no photos here.')}</p> : <AssetGrid assets={assets} chosen={chosen} onToggle={toggle} />}</>}
  </Sheet>;
}
