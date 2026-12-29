import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { ago, api, get, message, publicMedia, share, store, useLoad } from '../lib/api.ts';
import { readTheme, tone, toneVars } from '../lib/theme.ts';
import type { Block, Comment, MetaMap, PublicStory } from '../lib/types.ts';
import { allShots, chapters, openLabel, type Shot } from '../story/model.ts';
import type { PlaceView } from '../story/MapView.tsx';
import { StoryBody } from '../story/StoryBody.tsx';
import { Btn, Empty, Failed, Field, Icon, LangSwitch, Loading, Sheet, toast } from '../ui.tsx';
import { usePage } from '../App.tsx';
import type { G } from './Group.tsx';
import { useApp, useNotify } from './Notify.tsx';
import { count, t } from '../lib/i18n.ts';

const Lightbox = lazy(() => import('../story/Lightbox.tsx'));
type Data = { locked: boolean; story: PublicStory; blocks: Block[]; meta: MetaMap; likes: Record<string, number>; comments: Record<string, number>; liked: string[] };
type Person = { id: string; name: string; assets: string[] };
const GLOBAL = '__story__';
const reveal = (id: string | null) => setTimeout(() => document.querySelector(`[data-asset="${CSS.escape(id ?? '')}"]`)?.scrollIntoView({ block: 'center' }), 120);

export default function Viewer() {
  const { slug = '', group } = useParams(), { data, error, reload, setData } = useLoad<Data>(`/public/${encodeURIComponent(slug)}`);
  // Dentro de um grupo, é a password do grupo que abre a story.
  const g = useLoad<G>(group && data?.locked ? `/g/${encodeURIComponent(group)}` : null), [tried, setTried] = useState(false);
  useEffect(() => { if (g.data && !g.data.locked) void reload().then(() => setTried(true)); }, [g.data]);
  useApp(group ? { kind: 'g', slug: group } : { kind: 's', slug });
  if (error) return <Failed text={error.status === 404 ? t('This story doesn’t exist or is no longer shared') : error.message} retry={error.status === 404 ? undefined : reload} />;
  if (!data) return <Loading />;
  if (data.locked && group && !g.error && !tried) return g.data?.locked ? <Locked title={g.data.group.name} url={`/g/${encodeURIComponent(group)}/unlock`} done={g.reload} group /> : <Loading />;
  if (data.locked) return <Locked title={data.story.title} theme={data.story.theme} url={`/public/${encodeURIComponent(slug)}/unlock`} done={reload} />;
  return <Open key={slug} data={data} setData={setData} group={group} />;
}

export function Locked({ title, theme: raw, url, done, group }: { title: string; theme?: unknown; url: string; done: () => void; group?: boolean }) {
  const [pw, setPw] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), colours = tone(readTheme(raw), 0);
  usePage(title, colours.bg);
  const send = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await api('POST', url, { password: pw }); done(); } catch (x) { setErr(message(x)); setBusy(false); }
  };
  return <main className="gate" style={toneVars(colours)}><form onSubmit={send}><h1>{title}</h1><p>{t(group ? 'This group is protected. Ask whoever sent it to you for the password.' : 'This story is protected. Ask whoever sent it to you for the password.')}</p>
    <Field label="Password"><input type="password" value={pw} autoFocus required autoComplete="current-password" onChange={(e) => setPw(e.target.value)} /></Field>
    {err && <p role="alert"><strong>{err}</strong></p>}<Btn type="submit" kind="main" className="wide" busy={busy}>{t('Open')}</Btn></form><LangSwitch /></main>;
}

function Open({ data, setData, group }: { data: Data; group?: string; setData: (f: (d: Data | null) => Data | null) => void }) {
  const { story, blocks, meta, likes, comments } = data, slug = encodeURIComponent(story.slug);
  const theme = useMemo(() => readTheme(story.theme), [story.theme]), media = useMemo(() => publicMedia(slug), [slug]);
  const liked = useMemo(() => new Set(data.liked), [data.liked]);
  const [sheet, setSheet] = useState<null | 'chapters' | 'people' | 'contribute' | { asset: string }>(null);
  const [people, setPeople] = useState<Person[] | null>(null), [chosen, setChosen] = useState<string[]>([]);
  const [params, setParams] = useSearchParams(), nav = useNavigate(), loc = useLocation(), photo = params.get('photo');
  const notify = useNotify(group ? { kind: 'g', slug: group } : { kind: 's', slug: story.slug });

  const only = useMemo(() => {
    const sets = (people ?? []).filter((p) => chosen.includes(p.id)).map((p) => new Set(p.assets));
    return sets.length ? sets.reduce((a, b) => new Set([...a].filter((x) => b.has(x)))) : null;
  }, [people, chosen]);
  const shots = useMemo(() => allShots(blocks, meta).filter((s) => !only || only.has(s.id)), [blocks, meta, only]);
  // Lugar aberto a partir do mapa: a grelha dá lugar ao visualizador e volta quando ele se fecha.
  const [place, setPlace] = useState<PlaceView | null>(null), seen = useRef<string | null>(null);
  const here = useMemo(() => { if (!place) return shots; const by = new Map(shots.map((s) => [s.id, s])); return place.photos.flatMap((id) => by.get(id) ?? []); }, [place, shots]);
  if (photo) seen.current = photo;
  const openPlace = useCallback((p: PlaceView) => { seen.current = null; setPlace(p); }, []);
  const list = useMemo(() => chapters(blocks, meta, theme), [blocks, meta, theme]);
  const titled = list.filter((c) => c.title), page = tone(theme, 0, list[0]?.color);
  usePage(story.title, page.bg);

  const busy = useRef(new Set<string>());
  const like = useCallback(async (id: string, on?: boolean) => {
    const want = on ?? !liked.has(id);
    if (want === liked.has(id) || busy.current.has(id)) return;
    busy.current.add(id);
    const apply = (yes: boolean, n: (old: number) => number) => setData((d) => d && ({ ...d, liked: yes ? [...d.liked, id] : d.liked.filter((x) => x !== id), likes: { ...d.likes, [id]: Math.max(0, n(d.likes[id] ?? 0)) } }));
    apply(want, (n) => n + (want ? 1 : -1));
    try { const r = await api('PUT', `/public/${slug}/likes/${id}`, { liked: want }); setData((d) => d && ({ ...d, likes: { ...d.likes, [id]: r.count } })); }
    catch (e) { apply(!want, (n) => n + (want ? -1 : 1)); toast(message(e)); }
    finally { busy.current.delete(id); }
  }, [liked, slug]);
  const open = useCallback((id: string) => setParams((p) => { p.set('photo', id); return p; }, { state: { opened: true }, preventScrollReset: true }), [setParams]);
  // Quem entra directamente numa foto (por um aviso ou um link) fica nesse ponto da story ao fechá-la.
  const closePhoto = () => { if (loc.state?.opened) return nav(-1); setParams((p) => { p.delete('photo'); return p; }, { replace: true, preventScrollReset: true }); reveal(photo); };
  useEffect(() => { if (loc.state?.at) reveal(loc.state.at); }, []);
  const ctx = useMemo(() => ({ title: story.title, theme, meta, media, open, openPlace, like, liked, likes, comments, only }), [story.title, theme, meta, media, open, openPlace, like, liked, likes, comments, only]);

  const showPeople = async () => { setSheet('people'); if (!people) try { setPeople(await get(`/public/${slug}/people`)); } catch (e) { toast(message(e)); setSheet(null); } };
  const doShare = async () => { const r = await share(story.title, `${location.origin}/${slug}`); if (r !== 'shared') toast(r === 'copied' ? t('Link copied') : t('The link couldn’t be copied')); };
  const names = (people ?? []).filter((p) => chosen.includes(p.id)).map((p) => p.name || t('no name'));
  const total = comments[GLOBAL] ?? 0;

  return <main className="viewer" style={toneVars(page)}>
    {group && <Link className="corner left" to={`/g/${group}`} aria-label={t('Back to the group')}><Icon name="left" /></Link>}
    {story.published && <button type="button" className={`corner right ${notify.on ? 'on' : ''}`} aria-label={notify.on ? t('Notifications are on') : t('Get notifications')} onClick={notify.show}><Icon name="bell" /></button>}
    {(story.can_edit || !story.published) && <div className="author">{!story.published && <span>{t('Draft, only you can see it')}</span>}{story.can_edit && <Link to={`/editor/${story.can_edit}`}>{t('Edit')}</Link>}</div>}
    <StoryBody blocks={blocks} ctx={ctx} description={story.description} hasBar foot={!only && <StoryEnd total={total} onOpen={() => setSheet({ asset: GLOBAL })} onNotify={story.published && !notify.on ? notify.show : undefined} tone={toneVars(tone(theme, list.length, null))} />} />
    {only && !shots.length && <Empty title={t('No photo has all these people')} />}
    {only && <div className="filter-chip"><span>{names.join(t(' and '))}: {count(shots.length, 'photo')}</span><button type="button" aria-label={t('Show everything')} onClick={() => setChosen([])}><Icon name="close" size={18} /></button></div>}
    <Bar>
      {titled.length > 1 && !only && <button type="button" onClick={() => setSheet('chapters')}><Icon name="list" /><span>{t('Chapters')}</span></button>}
      <button type="button" onClick={showPeople}><Icon name="people" /><span>{t('People')}</span></button>
      <button type="button" onClick={() => setSheet({ asset: GLOBAL })}><Icon name="chat" /><span>{t('Comment')}</span>{total > 0 && <span className="badge">{total}</span>}</button>
      {story.contributions && <button type="button" onClick={() => setSheet('contribute')}><Icon name="plus" /><span>{t('Add')}</span></button>}
      <button type="button" onClick={doShare}><Icon name="share" /><span>{t('Share')}</span></button>
    </Bar>

    {place && !photo && <PlaceSheet place={place} shots={here} at={seen.current} media={media} meta={meta} onOpen={open} onClose={() => setPlace(null)} />}
    {photo && here.some((s) => s.id === photo) && <Suspense fallback={null}><Lightbox shots={here} start={photo} meta={meta} media={media} liked={liked} likes={likes} comments={comments} paused={!!sheet}
      onChange={(id) => { if (id !== photo) setParams((p) => { p.set('photo', id); return p; }, { replace: true, state: loc.state, preventScrollReset: true }); }} onClose={closePhoto} onLike={like} onComments={(asset) => setSheet({ asset })} /></Suspense>}

    {sheet === 'chapters' && <Sheet title={t('Chapters')} onClose={() => setSheet(null)}><ol className="chapter-list">{titled.map((c) => <li key={c.id}><button type="button" onClick={() => { setSheet(null); setTimeout(() => document.getElementById(`c-${c.id}`)?.scrollIntoView({ behavior: 'smooth' }), 60); }}>
      <Thumb id={c.blocks.flatMap((b) => b.content.asset_ids?.[0] ?? b.content.asset_id ?? [])[0]} media={media} />{c.title}</button></li>)}</ol></Sheet>}
    {sheet === 'people' && <Sheet title={t('Only photos with…')} onClose={() => setSheet(null)} foot={people?.length ? <><Btn disabled={!chosen.length} onClick={() => setChosen([])}>{t('Clear')}</Btn><Btn kind="main" onClick={() => { setSheet(null); scrollTo({ top: 0 }); }}>{chosen.length ? t('View {photos}', { photos: count(shots.length, 'photo') }) : t('View all')}</Btn></> : undefined}>
      {!people ? <Loading /> : !people.length ? <p className="note">{t('No people have been recognised in these photos yet.')}</p> : <div className="people">{people.map((p) => <button type="button" key={p.id} aria-pressed={chosen.includes(p.id)} onClick={() => setChosen((c) => (c.includes(p.id) ? c.filter((x) => x !== p.id) : [...c, p.id]))}>
        <img src={`/api/public/${slug}/people/${p.id}/thumb`} alt="" loading="lazy" /><span>{p.name || t('No name')}</span><small>{p.assets.length}</small></button>)}</div>}</Sheet>}
    {notify.sheet}
    {sheet === 'contribute' && <Contribute slug={slug} onClose={() => setSheet(null)} />}
    {typeof sheet === 'object' && sheet && <Comments slug={slug} asset={sheet.asset} onClose={() => setSheet(null)} onCount={(n) => setData((d) => d && ({ ...d, comments: { ...d.comments, [sheet.asset]: n } }))} />}
  </main>;
}

function PlaceSheet({ place, shots, at, media, meta, onOpen, onClose }: { place: PlaceView; shots: Shot[]; at: string | null; media: ReturnType<typeof publicMedia>; meta: MetaMap; onOpen: (id: string) => void; onClose: () => void }) {
  useEffect(() => { if (at) document.querySelector(`.hits [data-id="${CSS.escape(at)}"]`)?.scrollIntoView({ block: 'center' }); }, []);
  return <Sheet full title={place.title} onClose={onClose} foot={place.zoom && <Btn icon="map" onClick={() => { onClose(); place.zoom!(); }}>{t('Zoom in|map')}</Btn>}>
    <p className="note">{[count(shots.length, 'photo'), place.dates].filter(Boolean).join(', ')}</p>
    <ul className="hits">{shots.map((s) => <li key={s.id} data-id={s.id} style={{ backgroundColor: meta[s.id]?.color ?? undefined }}><button type="button" aria-label={openLabel(s.video, s.caption)} onClick={() => onOpen(s.id)}>
      <img src={media.thumb(s.id)} alt="" loading="lazy" decoding="async" />{s.video && <span className="play" aria-hidden="true"><Icon name="video" size={18} fill /></span>}</button></li>)}</ul></Sheet>;
}

const Thumb = ({ id, media }: { id?: string; media: ReturnType<typeof publicMedia> }) => (id ? <img src={media.thumb(id)} alt="" loading="lazy" /> : <span className="no-thumb" />);

function StoryEnd({ total, onOpen, onNotify, tone }: { total: number; onOpen: () => void; onNotify?: () => void; tone: React.CSSProperties }) {
  return <section className="chapter story-end" style={tone}><div><h2>{total ? count(total, 'comment') : t('Leave a message')}</h2><button type="button" onClick={onOpen}>{total ? t('Read and reply') : t('Write')}</button>{onNotify && <button type="button" className="quiet" onClick={onNotify}><Icon name="bell" />{t('Tell me about new photos')}</button>}<LangSwitch /></div></section>;
}

/** Barra de baixo: some ao ler para baixo, volta ao subir ou ao chegar ao fim. */
function Bar({ children }: { children: React.ReactNode }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let last = scrollY;
    const on = () => {
      const y = scrollY, end = y + innerHeight > document.documentElement.scrollHeight - 120;
      if (end || y < 80 || y < last - 6) setHidden(false); else if (y > last + 6) setHidden(true);
      last = y;
    };
    addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, []);
  return <nav className={`bar ${hidden ? 'away' : ''}`} aria-label={t('Story actions')} onFocus={() => setHidden(false)}>{children}</nav>;
}

function Comments({ slug, asset, onClose, onCount }: { slug: string; asset: string; onClose: () => void; onCount: (n: number) => void }) {
  const { data, setData, error, reload } = useLoad<Comment[]>(`/public/${slug}/comments/${asset}`), end = useRef<HTMLDivElement>(null);
  const [name, setName] = useState(store.get('mv_name') ?? ''), [body, setBody] = useState(''), [busy, setBusy] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const c = await api<Comment>('POST', `/public/${slug}/comments/${asset}`, { author_name: name, body });
      store.set('mv_name', name.trim());
      const next = [...(data ?? []), c];
      setData(next); onCount(next.length); setBody('');
      requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'end' }));
    } catch (x) { toast(message(x)); } finally { setBusy(false); }
  };
  return <Sheet title={asset === GLOBAL ? t('Comments') : t('Comments on the photo')} onClose={onClose} foot={<form className="comment-form" onSubmit={send}>
    <input aria-label={t('Your name')} placeholder={t('Your name')} value={name} required maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} />
    <div><textarea aria-label={t('Comment|noun')} placeholder={t('Write a comment')} value={body} required maxLength={2000} rows={1} onChange={(e) => setBody(e.target.value)} /><Btn type="submit" kind="main" busy={busy} disabled={!name.trim() || !body.trim()}>{t('Send')}</Btn></div>
  </form>}>
    {error ? <Failed text={error.message} retry={reload} /> : !data ? <Loading /> : !data.length ? <p className="note">{t('No comments yet. Be the first.')}</p> :
      <ul className="comments">{data.map((c) => <li key={c.id}><p><strong>{c.author_name}</strong> <time dateTime={c.created_at}>{ago(c.created_at)}</time></p><p>{c.body}</p></li>)}</ul>}
    <div ref={end} />
  </Sheet>;
}

type Item = { file: File; sent: number; state: 'wait' | 'done' | 'error'; error?: string };
function Contribute({ slug, onClose }: { slug: string; onClose: () => void }) {
  const [items, setItems] = useState<Item[]>([]), [name, setName] = useState(store.get('mv_name') ?? ''), [busy, setBusy] = useState(false), stop = useRef(new AbortController());
  useEffect(() => { stop.current = new AbortController(); return () => stop.current.abort(); }, []);
  const patch = (f: File, x: Partial<Item>) => setItems((l) => l.map((i) => (i.file === f ? { ...i, ...x } : i)));
  const base = `/public/${slug}/uploads`;
  const upload = async (f: File) => {
    const mime = f.type || (/\.(heic|heif)$/i.test(f.name) ? 'image/heic' : /\.(mov|mp4)$/i.test(f.name) ? 'video/mp4' : 'image/jpeg');
    const { id, chunk } = await api('POST', base, { name: f.name, size: f.size, mime, modified: f.lastModified, uploader_name: name });
    // Partes pequenas com repetição: aguenta a rede do telemóvel e o limite da Cloudflare.
    for (let at = 0; at < f.size; at += chunk) {
      for (let tries = 0; ; tries++) {
        try { await api('PUT', `${base}/${id}?offset=${at}`, f.slice(at, at + chunk), { signal: stop.current.signal }); break; }
        catch (e) { const s = (e as { status?: number }).status; if (tries >= 4 || (e as Error).name === 'AbortError' || (s && s < 500)) throw e; await new Promise((r) => setTimeout(r, 1000 * 2 ** tries)); }
      }
      patch(f, { sent: Math.min(f.size, at + chunk) });
    }
    await api('POST', `${base}/${id}/complete`);
  };
  const go = async () => {
    setBusy(true); store.set('mv_name', name.trim() || null);
    const queue = items.filter((i) => i.state !== 'done');
    const work = async () => { for (let i = queue.shift(); i; i = queue.shift()) { if (stop.current.signal.aborted) return; patch(i.file, { state: 'wait', sent: 0, error: undefined }); try { await upload(i.file); patch(i.file, { state: 'done' }); } catch (e) { patch(i.file, { state: 'error', error: message(e) }); } } };
    await Promise.all([work(), work()]);
    setBusy(false);
  };
  const left = items.filter((i) => i.state !== 'done').length, done = items.length > 0 && !left;
  return <Sheet title={t('Add your photos')} onClose={onClose} foot={done ? <Btn kind="main" onClick={onClose}>{t('Close')}</Btn> : <Btn kind="main" busy={busy} disabled={!left} onClick={go}>{busy ? t('Sending, {n} left', { n: left }) : left ? t('Send {files}', { files: count(left, 'file') }) : t('Send')}</Btn>}>
    {done ? <p>{t('Thank you! The photos will show in the story once they’re approved.')}</p> : <>
      <Field label={t('Your name')}><input value={name} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} disabled={busy} /></Field>
      <label className="btn wide pick-files"><Icon name="photo" />{t('Choose photos and videos')}<input type="file" className="sr" accept="image/*,video/*" multiple disabled={busy} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; setItems((l) => [...l, ...f.map((file) => ({ file, sent: 0, state: 'wait' as const }))]); }} /></label>
    </>}
    <ul className="uploads">{items.map((i, n) => <li key={n}><span>{i.file.name}</span>{i.state === 'done' ? <Icon name="check" /> : i.state === 'error' ? <em className="error">{i.error}</em> : busy ? <progress max={i.file.size} value={i.sent} aria-label={i.file.name} /> : <button type="button" aria-label={t('Remove {name}', { name: i.file.name })} onClick={() => setItems((l) => l.filter((x) => x !== i))}><Icon name="close" size={18} /></button>}</li>)}</ul>
  </Sheet>;
}
