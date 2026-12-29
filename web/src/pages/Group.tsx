import { lazy, Suspense, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { publicMedia, share, useLoad, type Media } from '../lib/api.ts';
import { tone, toneVars } from '../lib/theme.ts';
import type { MetaMap } from '../lib/types.ts';
import { Btn, Empty, Failed, Icon, LangSwitch, Loading, toast } from '../ui.tsx';
import { usePage } from '../App.tsx';
import { useApp, useNotify } from './Notify.tsx';
import { Locked } from './Viewer.tsx';
import { count, t } from '../lib/i18n.ts';

const Lightbox = lazy(() => import('../story/Lightbox.tsx'));
export type G = { locked: boolean; group: { name: string; slug: string; description?: string | null }; stories: { slug: string; title: string; description: string | null; cover: string | null; color: string | null }[] };

export default function Group() {
  const slug = useParams().slug!, { data, error, reload } = useLoad<G>(`/g/${encodeURIComponent(slug)}`), [params] = useSearchParams();
  usePage(data?.group.name ?? 'Memoire', '#0f3326');
  useApp({ kind: 'g', slug });
  if (error) return <Failed text={error.status === 404 ? t('This group doesn’t exist') : error.message} retry={error.status === 404 ? undefined : reload} />;
  if (!data) return <Loading />;
  if (data.locked) return <Locked title={data.group.name} url={`/g/${slug}/unlock`} done={reload} group />;
  return params.has('q') ? <Search slug={slug} /> : <Stories data={data} slug={slug} />;
}

function Stories({ data, slug }: { data: G; slug: string }) {
  const notify = useNotify({ kind: 'g', slug });
  const doShare = async () => { const r = await share(data.group.name, `${location.origin}/g/${slug}`); if (r !== 'shared') toast(r === 'copied' ? t('Link copied') : t('The link couldn’t be copied')); };
  return <main className="page group">
    <header><div><h1>{data.group.name}</h1><p className="note">{data.group.description || count(data.stories.length, 'story')}</p></div>
      <Btn icon="bell" kind={notify.on ? 'main' : 'soft'} label={notify.on ? t('Notifications are on') : t('Get notifications')} onClick={notify.show} /><Btn icon="share" label={t('Share')} onClick={doShare} /></header>
    {!data.stories.length ? <Empty title={t('There are no stories in this group yet')} /> : <Link className="find" to="?q=" state={{ search: true }}><Icon name="search" />{t('Search by person or subject')}</Link>}
    <ul className="covers big">{data.stories.map((s, i) => <li key={s.slug}><Link to={`/g/${slug}/${s.slug}`} style={toneVars(tone({ id: 'ecra', palette: 'auto', accent: null }, 0, s.color))}>
      {s.cover && <img src={publicMedia(s.slug).thumb(s.cover, i ? 'medium' : 'preview')} alt="" loading={i > 1 ? 'lazy' : 'eager'} />}<div><h2>{s.title}</h2>{s.description && <p>{s.description}</p>}</div></Link></li>)}</ul>
    <LangSwitch />
    {notify.sheet}
  </main>;
}

// ── Pesquisa nas fotos de todas as stories do grupo ───────────────
type Person = { id: string; name: string; count: number };
type Found = { total: number; items: { id: string; slug: string; title: string }[]; meta: MetaMap };
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const GLUE = new Set(['a', 'o', 'as', 'os', 'e', 'com', 'de', 'da', 'do', 'na', 'no', 'em', 'the', 'an', 'and', 'with', 'of', 'in', 'on', 'at']);

/** Tira do texto os nomes de pessoas do grupo: "Rosa na praia" passa a ser a Rosa mais "na praia". */
function splitNames(text: string, people: Person[]) {
  let rest = text.normalize('NFC');
  const hit: string[] = [], first = (p: Person) => p.name.split(' ')[0]!;
  for (const p of people.filter((x) => x.name)) {
    // Só o primeiro nome chega, se não houver mais ninguém com ele.
    const alone = people.filter((x) => plain(first(x)) === plain(first(p))).length === 1;
    for (const n of alone ? [p.name, first(p)] : [p.name]) {
      const at = n.length > 2 ? ` ${plain(rest)} `.indexOf(` ${plain(n)} `) : -1;
      if (at >= 0) { rest = `${rest.slice(0, at)}${rest.slice(at + n.normalize('NFC').length)}`; hit.push(p.id); break; }
    }
  }
  const words = rest.trim().split(/\s+/);
  return { hit, rest: hit.length && words.every((w) => GLUE.has(plain(w))) ? '' : words.join(' ') };
}

const howMany = (f: Found) => (f.total > f.items.length ? t('The first {n} of {total} photos', { n: f.items.length, total: f.total }) : count(f.total, 'photo'));

function Search({ slug }: { slug: string }) {
  const [params, setParams] = useSearchParams(), nav = useNavigate(), loc = useLocation(), input = useRef<HTMLInputElement>(null);
  const q = params.get('q') ?? '', p = params.get('p') ?? '', photo = params.get('photo'), chosen = useMemo(() => p.split(',').filter(Boolean), [p]);
  const [text, setText] = useState(q), people = useLoad<Person[]>(`/g/${slug}/people`);
  const found = useLoad<Found>(q || p ? `/g/${slug}/search?${new URLSearchParams({ q, people: p })}` : null), data = found.data;

  const go = (words: string, ids: string[]) => setParams({ q: words, ...(ids.length ? { p: ids.join(',') } : {}) }, { replace: true, state: loc.state, preventScrollReset: true });
  const submit = (e: FormEvent) => {
    e.preventDefault(); input.current?.blur();
    const { hit, rest } = splitNames(text, people.data ?? []);
    setText(rest); go(rest, [...new Set([...chosen, ...hit])]);
  };
  const toggle = (id: string) => go(q, chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const leave = () => { if (loc.state?.search) nav(-1); else setParams({}, { replace: true }); };

  // Ao escrever um nome, ficam só as caras que condizem.
  const faces = useMemo(() => {
    const all = people.data ?? [], words = text === q ? [] : plain(text).split(/\s+/).filter((w) => w.length > 1 && !GLUE.has(w));
    const match = all.filter((x) => x.name && words.some((w) => plain(x.name).split(' ').some((n) => n.startsWith(w))));
    const rest = (match.length ? match : all).filter((x) => !chosen.includes(x.id));
    return [...all.filter((x) => chosen.includes(x.id)), ...rest];
  }, [people.data, text, q, chosen]);

  const media = useMemo<Media>(() => {
    const at = new Map(data?.items.map((i) => [i.id, publicMedia(i.slug)])), of = (id: string) => at.get(id)!;
    return { thumb: (id, size) => of(id).thumb(id, size), video: (id) => of(id).video(id), original: (id) => of(id).original(id) };
  }, [data]);
  const shots = useMemo(() => (data?.items ?? []).map((i) => ({ id: i.id, caption: '', video: data!.meta[i.id]?.type === 'VIDEO' })), [data]);
  const patch = (id: string | null) => (prev: URLSearchParams) => { if (id) prev.set('photo', id); else prev.delete('photo'); return prev; };
  const close = () => { if (loc.state?.opened) nav(-1); else setParams(patch(null), { replace: true, state: loc.state, preventScrollReset: true }); };

  return <main className="page search">
    <form role="search" onSubmit={submit}><Btn icon="left" kind="plain" label={t('Back to the stories')} onClick={leave} />
      <input ref={input} type="search" enterKeyHint="search" autoFocus={!q && !p} aria-label={t('Search the group’s photos')} placeholder={t('Beach, cake, sunset…')} value={text} maxLength={200} onChange={(e) => { setText(e.target.value); if (!e.target.value && q) go('', chosen); }} />
      <Btn icon="search" kind="main" type="submit" label={t('Search')} /></form>
    {faces.length > 0 && <div className="people faces" role="group" aria-label={t('People')}>{faces.map((x) => <button type="button" key={x.id} aria-pressed={chosen.includes(x.id)} onClick={() => toggle(x.id)}>
      <img src={`/api/g/${slug}/people/${x.id}/thumb`} alt="" loading="lazy" /><span>{x.name || t('No name')}</span></button>)}</div>}

    {!q && !p ? <p className="note">{t('Choose a person, type what you’re looking for, or do both.')}</p>
      : found.error ? <Failed text={found.error.message} retry={found.reload} />
      : !data ? <Loading />
      : !data.total ? <Empty title={t('No photos found')}>{q ? <p>{t(chosen.length ? 'Try simple words, such as beach, cake or dog, or remove a person.' : 'Try simple words, such as beach, cake or dog.')}</p> : <p>{t('There are no photos with all these people together.')}</p>}</Empty>
      : <><p className="note" role="status">{q ? t('{photos}, best matches first', { photos: howMany(data) }) : howMany(data)}</p>
        <ul className="hits">{data.items.map((i) => <li key={i.id} style={{ backgroundColor: data.meta[i.id]?.color ?? undefined }}><button type="button" aria-label={t(data.meta[i.id]?.type === 'VIDEO' ? 'Open video from {title}' : 'Open photo from {title}', { title: i.title })}
          onClick={() => setParams(patch(i.id), { state: { ...loc.state, opened: true }, preventScrollReset: true })}><img src={media.thumb(i.id)} alt="" loading="lazy" decoding="async" />{data.meta[i.id]?.type === 'VIDEO' && <span className="play" aria-hidden="true"><Icon name="video" size={20} fill /></span>}</button></li>)}</ul></>}

    {photo && shots.some((s) => s.id === photo) && <Suspense fallback={null}><Lightbox shots={shots} start={photo} meta={data!.meta} media={media} paused={false}
      onChange={(id) => { if (id !== photo) setParams(patch(id), { replace: true, state: loc.state, preventScrollReset: true }); }} onClose={close}
      link={(id) => { const i = data!.items.find((x) => x.id === id)!; return <Link to={`/g/${slug}/${i.slug}`} state={{ at: id }}><Icon name="album" size={26} /><span>{t('See in {title}', { title: i.title })}</span></Link>; }} /></Suspense>}
  </main>;
}
