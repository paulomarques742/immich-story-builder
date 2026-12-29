import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { ago, api, copy, libraryMedia, message, slugify, useLoad } from '../lib/api.ts';
import type { Group, Story } from '../lib/types.ts';
import { StorySettings } from '../editor/StorySettings.tsx';
import { Btn, confirm, Empty, Failed, Field, Icon, Loading, Sheet, toast } from '../ui.tsx';
import { useUser } from '../App.tsx';
import { Shell } from './Shell.tsx';
import { count, t } from '../lib/i18n.ts';

export default function Dashboard() {
  const { tab } = useParams();
  if (!tab) return <Stories />;
  if (tab === 'grupos') return <Groups />;
  if (tab === 'utilizadores') return <Users />;
  return <Navigate to="/dashboard" replace />;
}
const copyLink = async (path: string) => toast((await copy(location.origin + path)) === 'copied' ? t('Link copied') : t('The link couldn’t be copied'));

function Stories() {
  const { data, error, reload } = useLoad<Story[]>('/stories'), nav = useNavigate();
  const [create, setCreate] = useState(false), [title, setTitle] = useState(''), [busy, setBusy] = useState(false), [menu, setMenu] = useState<Story | null>(null), [settings, setSettings] = useState<Story | null>(null);
  const make = async (album: boolean) => {
    if (!title.trim()) return toast(t('Give the story a title'));
    setBusy(true);
    try { const s = await api<Story>('POST', '/stories', { title }); nav(`/editor/${s.id}${album ? '?importar=1' : ''}`); } catch (e) { toast(message(e)); setBusy(false); }
  };
  const remove = async (s: Story) => {
    setMenu(null);
    if (!await confirm({ title: t('Delete “{title}”?', { title: s.title }), text: t('The link will stop working, and comments and likes will be lost. The photos stay in Immich.'), action: t('Delete'), danger: true })) return;
    try { await api('DELETE', `/stories/${s.id}`); toast(t('Story deleted')); await reload(); } catch (e) { toast(message(e)); }
  };
  return <Shell title="Stories" action={<Btn kind="main" icon="plus" onClick={() => setCreate(true)}>{t('New|f')}</Btn>}>
    {error ? <Failed text={error.message} retry={reload} /> : !data ? <Loading /> : !data.length ? <Empty title={t('You don’t have any stories yet')}><p>{t('Pick an Immich album and the first version puts itself together.')}</p><Btn kind="main" onClick={() => setCreate(true)}>{t('Create story')}</Btn></Empty> :
      <ul className="covers">{data.map((s) => { const todo = (s.pending_sync ?? 0) + (s.pending_contributions ?? 0); return <li key={s.id}>
        <Link to={`/editor/${s.id}`}>{s.cover && <img src={libraryMedia.thumb(s.cover, 'medium')} alt="" loading="lazy" />}<div><h2>{s.title}</h2><p>{s.published ? t('Published') : t('Draft')}{s.has_password && <Icon name="lock" size={16} />}</p></div></Link>
        {todo > 0 && <span className="badge todo">{s.pending_contributions ? count(s.pending_contributions, 'review') : t('New photos')}</span>}
        <Btn icon="more" label={t('Options for {title}', { title: s.title })} onClick={() => setMenu(s)} /></li>; })}</ul>}
    {create && <Sheet title={t('New story')} onClose={() => setCreate(false)} foot={<><Btn busy={busy} onClick={() => make(false)}>{t('Blank')}</Btn><Btn kind="main" busy={busy} onClick={() => make(true)}>{t('From an album')}</Btn></>}>
      <form onSubmit={(e) => { e.preventDefault(); void make(true); }}><Field label={t('Title')}><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></Field></form></Sheet>}
    {menu && <Sheet title={menu.title} onClose={() => setMenu(null)}><div className="menu">
      <Link to={`/${menu.slug}`}><Icon name="eye" />{t('View')}</Link>
      <button type="button" onClick={() => { void copyLink(`/${menu.slug}`); setMenu(null); }}><Icon name="share" />{t('Copy link')}</button>
      <button type="button" onClick={() => { setSettings(menu); setMenu(null); }}><Icon name="gear" />{t('Settings')}</button>
      <button type="button" onClick={() => remove(menu)}><Icon name="trash" />{t('Delete')}</button></div><p className="note">{t('Changed {when}', { when: ago(menu.updated_at) })}</p></Sheet>}
    {settings && <StorySettings story={settings} onChange={setSettings} onClose={() => { setSettings(null); void reload(); }} />}
  </Shell>;
}

function Groups() {
  const { data, error, reload } = useLoad<Group[]>('/groups'), [name, setName] = useState(''), [create, setCreate] = useState(false), [open, setOpen] = useState<Group | null>(null);
  const make = async (e?: FormEvent) => { e?.preventDefault(); try { const g = await api<Group>('POST', '/groups', { name }); setCreate(false); setName(''); setOpen(g); await reload(); } catch (x) { toast(message(x)); } };
  return <Shell title={t('Groups')} action={<Btn kind="main" icon="plus" onClick={() => setCreate(true)}>{t('New')}</Btn>}>
    {error ? <Failed text={error.message} retry={reload} /> : !data ? <Loading /> : !data.length ? <Empty title={t('No groups')}><p>{t('A group has one permanent link to all the stories you add to it. Good for the family.')}</p><Btn kind="main" onClick={() => setCreate(true)}>{t('Create group')}</Btn></Empty> :
      <ul className="rows big">{data.map((g) => <li key={g.id}><button type="button" onClick={() => setOpen(g)}><strong>{g.name}</strong><small>{count(g.story_ids.length, 'story')}{g.has_password && t(', with password')}</small></button><Btn icon="share" label={t('Copy link to {name}', { name: g.name })} onClick={() => copyLink(`/g/${g.slug}`)} /></li>)}</ul>}
    {create && <Sheet title={t('New group')} onClose={() => setCreate(false)} foot={<Btn kind="main" onClick={() => make()} disabled={!name.trim()}>{t('Create')}</Btn>}><form onSubmit={make}><Field label={t('Name')}><input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field></form></Sheet>}
    {open && <GroupSheet group={open} onClose={() => { setOpen(null); void reload(); }} />}
  </Shell>;
}

function GroupSheet({ group, onClose }: { group: Group; onClose: () => void }) {
  const stories = useLoad<Story[]>('/stories'), [g, setG] = useState(group), [f, setF] = useState({ name: group.name, slug: group.slug, description: group.description ?? '' }), [ids, setIds] = useState(group.story_ids), [pw, setPw] = useState(''), [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: k === 'slug' ? slugify(e.target.value) : e.target.value }));
  const save = async () => {
    setBusy(true);
    try { await api('PUT', `/groups/${g.id}`, f); await api('PUT', `/groups/${g.id}/stories`, { story_ids: ids }); if (pw) await api('POST', `/groups/${g.id}/password`, { password: pw }); toast(t('Group saved')); onClose(); }
    catch (e) { toast(message(e)); setBusy(false); }
  };
  const remove = async () => { if (!await confirm({ title: t('Delete the group “{name}”?', { name: g.name }), text: t('The group link will stop working. The stories stay as they are.'), action: t('Delete'), danger: true })) return; try { await api('DELETE', `/groups/${g.id}`); onClose(); } catch (e) { toast(message(e)); } };
  return <Sheet title={g.name} onClose={onClose} foot={<><Btn icon="trash" label={t('Delete group')} onClick={remove} /><Btn icon="share" label={t('Copy link')} onClick={() => copyLink(`/g/${g.slug}`)} /><Btn kind="main" busy={busy} onClick={save}>{t('Save')}</Btn></>}>
    <Field label={t('Name')}><input value={f.name} onChange={set('name')} /></Field><Field label="Link" hint={`${location.host}/g/${f.slug}`}><input value={f.slug} onChange={set('slug')} autoCapitalize="none" /></Field>
    <Field label={t('Description')}><textarea rows={2} value={f.description} onChange={set('description')} /></Field>
    <Field label={g.has_password ? t('Change password') : t('Password (optional)')} hint={t('People who enter the group can open all its stories without the password of each one.')}><input value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" autoCapitalize="none" /></Field>
    {g.has_password && <Btn onClick={async () => { try { setG(await api('POST', `/groups/${g.id}/password`, { password: null })); toast(t('Password removed')); } catch (e) { toast(message(e)); } }}>{t('Remove password')}</Btn>}
    <fieldset className="checks"><legend>{t('Stories in the group')}</legend>{stories.data?.map((s) => <label key={s.id}><input type="checkbox" checked={ids.includes(s.id)} onChange={(e) => setIds((l) => (e.target.checked ? [...l, s.id] : l.filter((x) => x !== s.id)))} /><span>{s.title}{!s.published && <small>{t('Draft, only shows once it’s published')}</small>}</span></label>)}</fieldset>
  </Sheet>;
}

type Account = { id: string; name: string; email: string; role: string; approved: number; created_at: string };
function Users() {
  const { user } = useUser(), { data, error, reload } = useLoad<Account[]>('/admin/users');
  const act = async (f: () => Promise<unknown>, ok: string) => { try { await f(); toast(ok); await reload(); } catch (e) { toast(message(e)); } };
  const remove = async (u: Account) => { if (await confirm({ title: t('Delete {name}’s account?', { name: u.name }), text: t('This account’s stories and groups will become yours.'), action: t('Delete'), danger: true })) await act(() => api('DELETE', `/admin/users/${u.id}`), t('Account deleted')); };
  return <Shell title={t('Accounts')}>{error ? <Failed text={error.message} retry={reload} /> : !data ? <Loading /> : <ul className="rows big">{data.map((u) => <li key={u.id}><div><strong>{u.name}</strong><small>{u.email}</small></div>
    {!u.approved && <Btn kind="main" onClick={() => act(() => api('POST', `/admin/users/${u.id}/approve`), t('Account approved'))}>{t('Approve')}</Btn>}{u.id !== user?.id && <Btn icon="trash" label={t('Delete {name}', { name: u.name })} onClick={() => remove(u)} />}</li>)}</ul>}</Shell>;
}
