import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { ago, api, copy, libraryMedia, message, plural, slugify, useLoad } from '../lib/api.ts';
import type { Group, Story } from '../lib/types.ts';
import { StorySettings } from '../editor/StorySettings.tsx';
import { Btn, confirm, Empty, Failed, Field, Icon, Loading, Sheet, toast } from '../ui.tsx';
import { useUser } from '../App.tsx';
import { Shell } from './Shell.tsx';

export default function Dashboard() {
  const { tab } = useParams();
  if (!tab) return <Stories />;
  if (tab === 'grupos') return <Groups />;
  if (tab === 'utilizadores') return <Users />;
  return <Navigate to="/dashboard" replace />;
}
const copyLink = async (path: string) => toast((await copy(location.origin + path)) === 'copied' ? 'Link copiado' : 'Não foi possível copiar o link');

function Stories() {
  const { data, error, reload } = useLoad<Story[]>('/stories'), nav = useNavigate();
  const [create, setCreate] = useState(false), [title, setTitle] = useState(''), [busy, setBusy] = useState(false), [menu, setMenu] = useState<Story | null>(null), [settings, setSettings] = useState<Story | null>(null);
  const make = async (album: boolean) => {
    if (!title.trim()) return toast('Dá um título à story');
    setBusy(true);
    try { const s = await api<Story>('POST', '/stories', { title }); nav(`/editor/${s.id}${album ? '?importar=1' : ''}`); } catch (e) { toast(message(e)); setBusy(false); }
  };
  const remove = async (s: Story) => {
    setMenu(null);
    if (!await confirm({ title: `Eliminar “${s.title}”?`, text: 'O link deixa de funcionar e os comentários e gostos perdem-se. As fotos continuam no Immich.', action: 'Eliminar', danger: true })) return;
    try { await api('DELETE', `/stories/${s.id}`); toast('Story eliminada'); await reload(); } catch (e) { toast(message(e)); }
  };
  return <Shell title="Stories" action={<Btn kind="main" icon="plus" onClick={() => setCreate(true)}>Nova</Btn>}>
    {error ? <Failed text={error.message} retry={reload} /> : !data ? <Loading /> : !data.length ? <Empty title="Ainda não tens stories"><p>Escolhe um álbum do Immich e a primeira versão monta-se sozinha.</p><Btn kind="main" onClick={() => setCreate(true)}>Criar story</Btn></Empty> :
      <ul className="covers">{data.map((s) => { const todo = (s.pending_sync ?? 0) + (s.pending_contributions ?? 0); return <li key={s.id}>
        <Link to={`/editor/${s.id}`}>{s.cover && <img src={libraryMedia.thumb(s.cover, 'medium')} alt="" loading="lazy" />}<div><h2>{s.title}</h2><p>{s.published ? 'Publicada' : 'Rascunho'}{s.has_password && <Icon name="lock" size={16} />}</p></div></Link>
        {todo > 0 && <span className="badge todo">{s.pending_contributions ? plural(s.pending_contributions, 'envio por rever', 'envios por rever') : 'Fotos novas'}</span>}
        <Btn icon="more" label={`Opções de ${s.title}`} onClick={() => setMenu(s)} /></li>; })}</ul>}
    {create && <Sheet title="Nova story" onClose={() => setCreate(false)} foot={<><Btn busy={busy} onClick={() => make(false)}>Vazia</Btn><Btn kind="main" busy={busy} onClick={() => make(true)}>A partir de álbum</Btn></>}>
      <form onSubmit={(e) => { e.preventDefault(); void make(true); }}><Field label="Título"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></Field></form></Sheet>}
    {menu && <Sheet title={menu.title} onClose={() => setMenu(null)}><div className="menu">
      <Link to={`/${menu.slug}`}><Icon name="eye" />Ver</Link>
      <button type="button" onClick={() => { void copyLink(`/${menu.slug}`); setMenu(null); }}><Icon name="share" />Copiar link</button>
      <button type="button" onClick={() => { setSettings(menu); setMenu(null); }}><Icon name="gear" />Definições</button>
      <button type="button" onClick={() => remove(menu)}><Icon name="trash" />Eliminar</button></div><p className="note">Alterada {ago(menu.updated_at)}</p></Sheet>}
    {settings && <StorySettings story={settings} onChange={setSettings} onClose={() => { setSettings(null); void reload(); }} />}
  </Shell>;
}

function Groups() {
  const { data, error, reload } = useLoad<Group[]>('/groups'), [name, setName] = useState(''), [create, setCreate] = useState(false), [open, setOpen] = useState<Group | null>(null);
  const make = async (e?: FormEvent) => { e?.preventDefault(); try { const g = await api<Group>('POST', '/groups', { name }); setCreate(false); setName(''); setOpen(g); await reload(); } catch (x) { toast(message(x)); } };
  return <Shell title="Grupos" action={<Btn kind="main" icon="plus" onClick={() => setCreate(true)}>Novo</Btn>}>
    {error ? <Failed text={error.message} retry={reload} /> : !data ? <Loading /> : !data.length ? <Empty title="Sem grupos"><p>Um grupo tem um link fixo com todas as stories que lhe juntares. Bom para a família.</p><Btn kind="main" onClick={() => setCreate(true)}>Criar grupo</Btn></Empty> :
      <ul className="rows big">{data.map((g) => <li key={g.id}><button type="button" onClick={() => setOpen(g)}><strong>{g.name}</strong><small>{plural(g.story_ids.length, 'story', 'stories')}{g.has_password && ', com password'}</small></button><Btn icon="share" label={`Copiar link de ${g.name}`} onClick={() => copyLink(`/g/${g.slug}`)} /></li>)}</ul>}
    {create && <Sheet title="Novo grupo" onClose={() => setCreate(false)} foot={<Btn kind="main" onClick={() => make()} disabled={!name.trim()}>Criar</Btn>}><form onSubmit={make}><Field label="Nome"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field></form></Sheet>}
    {open && <GroupSheet group={open} onClose={() => { setOpen(null); void reload(); }} />}
  </Shell>;
}

function GroupSheet({ group, onClose }: { group: Group; onClose: () => void }) {
  const stories = useLoad<Story[]>('/stories'), [g, setG] = useState(group), [f, setF] = useState({ name: group.name, slug: group.slug, description: group.description ?? '' }), [ids, setIds] = useState(group.story_ids), [pw, setPw] = useState(''), [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: k === 'slug' ? slugify(e.target.value) : e.target.value }));
  const save = async () => {
    setBusy(true);
    try { await api('PUT', `/groups/${g.id}`, f); await api('PUT', `/groups/${g.id}/stories`, { story_ids: ids }); if (pw) await api('POST', `/groups/${g.id}/password`, { password: pw }); toast('Grupo guardado'); onClose(); }
    catch (e) { toast(message(e)); setBusy(false); }
  };
  const remove = async () => { if (!await confirm({ title: `Eliminar o grupo “${g.name}”?`, text: 'O link do grupo deixa de funcionar. As stories ficam como estão.', action: 'Eliminar', danger: true })) return; try { await api('DELETE', `/groups/${g.id}`); onClose(); } catch (e) { toast(message(e)); } };
  return <Sheet title={g.name} onClose={onClose} foot={<><Btn icon="trash" label="Eliminar grupo" onClick={remove} /><Btn icon="share" label="Copiar link" onClick={() => copyLink(`/g/${g.slug}`)} /><Btn kind="main" busy={busy} onClick={save}>Guardar</Btn></>}>
    <Field label="Nome"><input value={f.name} onChange={set('name')} /></Field><Field label="Link" hint={`${location.host}/g/${f.slug}`}><input value={f.slug} onChange={set('slug')} autoCapitalize="none" /></Field>
    <Field label="Descrição"><textarea rows={2} value={f.description} onChange={set('description')} /></Field>
    <Field label={g.has_password ? 'Mudar password' : 'Password (opcional)'} hint="Quem entra no grupo abre todas as stories sem pedir a password de cada uma."><input value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" autoCapitalize="none" /></Field>
    {g.has_password && <Btn onClick={async () => { try { setG(await api('POST', `/groups/${g.id}/password`, { password: null })); toast('Password retirada'); } catch (e) { toast(message(e)); } }}>Retirar password</Btn>}
    <fieldset className="checks"><legend>Stories no grupo</legend>{stories.data?.map((s) => <label key={s.id}><input type="checkbox" checked={ids.includes(s.id)} onChange={(e) => setIds((l) => (e.target.checked ? [...l, s.id] : l.filter((x) => x !== s.id)))} /><span>{s.title}{!s.published && <small>Rascunho, só aparece depois de publicada</small>}</span></label>)}</fieldset>
  </Sheet>;
}

type Account = { id: string; name: string; email: string; role: string; approved: number; created_at: string };
function Users() {
  const { user } = useUser(), { data, error, reload } = useLoad<Account[]>('/admin/users');
  const act = async (f: () => Promise<unknown>, ok: string) => { try { await f(); toast(ok); await reload(); } catch (e) { toast(message(e)); } };
  const remove = async (u: Account) => { if (await confirm({ title: `Eliminar a conta de ${u.name}?`, text: 'As stories e os grupos desta conta passam para ti.', action: 'Eliminar', danger: true })) await act(() => api('DELETE', `/admin/users/${u.id}`), 'Conta eliminada'); };
  return <Shell title="Contas">{error ? <Failed text={error.message} retry={reload} /> : !data ? <Loading /> : <ul className="rows big">{data.map((u) => <li key={u.id}><div><strong>{u.name}</strong><small>{u.email}</small></div>
    {!u.approved && <Btn kind="main" onClick={() => act(() => api('POST', `/admin/users/${u.id}/approve`), 'Conta aprovada')}>Aprovar</Btn>}{u.id !== user?.id && <Btn icon="trash" label={`Eliminar ${u.name}`} onClick={() => remove(u)} />}</li>)}</ul>}</Shell>;
}
