import { useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router';
import { ago, api, message, useLoad } from '../lib/api.ts';
import { Btn, Choice, Icon, Loading, Sheet, toast } from '../ui.tsx';
import { usePage, useUser } from '../App.tsx';
import { lang, rich, setLang, t } from '../lib/i18n.ts';

type Note = { id: string; type: 'new_comment' | 'new_contribution'; read: number; created_at: string; payload: { story_id: string; story_title: string; story_slug: string; asset_id?: string; author_name: string; body?: string } };

/** Moldura das páginas de quem cria: menu em baixo no telemóvel, em cima em ecrãs largos. */
export function Shell({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const { user, setUser } = useUser(), nav = useNavigate(), notes = useLoad<Note[]>('/notifications'), [open, setOpen] = useState<null | 'notes' | 'me'>(null);
  usePage(title, '#0f3326');
  const unread = notes.data?.filter((n) => !n.read).length ?? 0;
  const closeNotes = () => { setOpen(null); if (unread) api('POST', '/notifications/read-all').then(notes.reload).catch(() => {}); };
  const go = (n: Note) => { closeNotes(); nav(n.type === 'new_contribution' ? `/editor/${n.payload.story_id}?contribuicoes=1` : `/${n.payload.story_slug}${n.payload.asset_id && n.payload.asset_id !== '__story__' ? `?photo=${n.payload.asset_id}` : ''}`); };
  return <div className="page">
    <header><h1>{title}</h1>{action}<Btn icon="bell" label={t('Notifications')} badge={unread} onClick={() => { void notes.reload(); setOpen('notes'); }} /><Btn aria-label={t('Account')} className="me" onClick={() => setOpen('me')}>{user?.name.trim()[0]?.toUpperCase()}</Btn></header>
    <main>{children}</main>
    <nav className="tabs" aria-label={t('Main')}>
      <NavLink to="/dashboard" end><Icon name="album" /><span>Stories</span></NavLink><NavLink to="/dashboard/grupos"><Icon name="grid" /><span>{t('Groups')}</span></NavLink>
      <NavLink to="/social"><Icon name="chat" /><span>{t('Activity')}</span></NavLink>{user?.role === 'admin' && <NavLink to="/dashboard/utilizadores"><Icon name="people" /><span>{t('Accounts')}</span></NavLink>}
    </nav>
    {open === 'notes' && <Sheet title={t('Notifications')} onClose={closeNotes}>{!notes.data ? <Loading /> : !notes.data.length ? <p className="note">{t('Nothing new.')}</p> : <ul className="rows">{notes.data.map((n) => <li key={n.id} className={n.read ? '' : 'unread'}><button type="button" onClick={() => go(n)}>
      <span>{rich(n.type === 'new_comment' ? '{who} commented on {story}' : '{who} added photos to {story}', { who: <strong>{n.payload.author_name || t('Someone')}</strong>, story: <strong>{n.payload.story_title}</strong> })}</span>{n.payload.body && <span>{n.payload.body}</span>}<small>{ago(n.created_at)}</small></button></li>)}</ul>}</Sheet>}
    {open === 'me' && <Sheet title={user?.name ?? t('Account')} onClose={() => setOpen(null)}><p className="note">{user?.email}</p><Choice label={t('Language')} value={lang} options={[['en', 'English'], ['pt', 'Português']]} onChange={setLang} /><Btn icon="out" className="wide" onClick={async () => { try { await api('POST', '/auth/logout'); setUser(null); nav('/login'); } catch (e) { toast(message(e)); } }}>{t('Sign out')}</Btn></Sheet>}
  </div>;
}
