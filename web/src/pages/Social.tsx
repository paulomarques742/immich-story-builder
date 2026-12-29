import { useState } from 'react';
import { Link } from 'react-router';
import { ago, api, libraryMedia, message, useLoad } from '../lib/api.ts';
import type { Story } from '../lib/types.ts';
import { Btn, confirm, Empty, Failed, Icon, Loading, toast } from '../ui.tsx';
import { Shell } from './Shell.tsx';
import { count, t } from '../lib/i18n.ts';

type C = { id: string; author_name: string; body: string; asset_id: string; created_at: string; story_id: string; story_title: string; story_slug: string };
type A = { story_id: string; story_title: string; story_slug: string; asset_id: string; likes: number; comments?: number };
const link = (x: { story_slug: string; asset_id: string }) => `/${x.story_slug}${x.asset_id === '__story__' ? '' : `?photo=${x.asset_id}`}`;

export default function Social() {
  const [tab, setTab] = useState<'feed' | 'assets' | 'ranking'>('feed');
  return <Shell title={t('Activity')}><div className="switch" role="tablist">{([['feed', t('Comments')], ['assets', t('By story')], ['ranking', t('Most liked')]] as const).map(([k, t]) => <button type="button" role="tab" key={k} aria-selected={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>
    {tab === 'feed' ? <Feed /> : <Photos key={tab} kind={tab} />}</Shell>;
}

function Feed() {
  const [story, setStory] = useState(''), stories = useLoad<Story[]>('/stories'), { data, error, reload } = useLoad<C[]>(`/social/feed${story ? `?story=${story}` : ''}`);
  const remove = async (c: C) => { if (!await confirm({ title: t('Delete comment?'), text: `${c.author_name}: ${c.body}`, action: t('Delete|comment'), danger: true })) return; try { await api('DELETE', `/comments/${c.id}`); await reload(); } catch (e) { toast(message(e)); } };
  return <>{(stories.data?.length ?? 0) > 1 && <select aria-label="Story" value={story} onChange={(e) => setStory(e.target.value)}><option value="">{t('All stories')}</option>{stories.data!.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>}
    {error ? <Failed text={error.message} retry={reload} /> : !data ? <Loading /> : !data.length ? <Empty title={t('No comments yet')} /> : <ul className="rows big">{data.map((c) => <li key={c.id}>
      <Link to={link(c)}>{c.asset_id !== '__story__' && <img src={libraryMedia.thumb(c.asset_id)} alt="" loading="lazy" />}<span><strong>{c.author_name}</strong><span>{c.body}</span><small>{c.story_title}, {ago(c.created_at)}</small></span></Link><Btn icon="trash" label={t('Delete comment')} kind="plain" onClick={() => remove(c)} /></li>)}</ul>}</>;
}

function Photos({ kind }: { kind: 'assets' | 'ranking' }) {
  const { data, error, reload } = useLoad<A[]>(`/social/${kind}`);
  if (error) return <Failed text={error.message} retry={reload} />;
  if (!data) return <Loading />;
  if (!data.length) return <Empty title={t('No likes yet')} />;
  const groups = kind === 'ranking' ? [['', data] as const] : [...Map.groupBy(data, (a) => a.story_id).values()].map((l) => [l[0]!.story_title, l] as const);
  return <>{groups.map(([title, list], i) => <section key={i} className="shots">{title && <h2>{title}</h2>}<ul>{list.map((a) => <li key={a.story_id + a.asset_id}><Link to={link(a)} aria-label={`${count(a.likes, 'like')}${a.comments ? `, ${count(a.comments, 'comment')}` : ''}`}><img src={libraryMedia.thumb(a.asset_id, 'medium')} alt="" loading="lazy" /><span><Icon name="heart" size={16} fill />{a.likes}{!!a.comments && <><Icon name="chat" size={16} />{a.comments}</>}</span></Link></li>)}</ul></section>)}</>;
}
