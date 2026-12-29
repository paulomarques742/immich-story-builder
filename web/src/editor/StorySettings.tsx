import { useEffect, useState } from 'react';
import { api, get, libraryMedia, message, share, slugify, useLoad } from '../lib/api.ts';
import type { Group, Story } from '../lib/types.ts';
import { Btn, Choice, Field, Sheet, Toggle, toast } from '../ui.tsx';
import { t } from '../lib/i18n.ts';

export function StorySettings({ story, onChange, onClose, onCover }: { story: Story; onChange: (s: Story) => void; onClose: () => void; onCover?: () => void }) {
  const groups = useLoad<Group[]>('/groups'), [inGroups, setInGroups] = useState<string[] | null>(null), [f, setF] = useState({ title: story.title, description: story.description ?? '', slug: story.slug }), [pw, setPw] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { get<string[]>(`/stories/${story.id}/groups`).then(setInGroups).catch(() => {}); }, [story.id]);
  const put = async (x: Partial<Story>) => { onChange({ ...story, ...x }); try { onChange(await api('PUT', `/stories/${story.id}`, x)); } catch (e) { onChange(story); toast(message(e)); } };
  const password = async (password: string | null) => { try { onChange(await api('POST', `/stories/${story.id}/password`, { password })); setPw(''); toast(password ? t('Password saved') : t('Password removed')); } catch (e) { toast(message(e)); } };
  const setGroup = async (id: string, on: boolean) => {
    const old = inGroups!, next = on ? [...old, id] : old.filter((x) => x !== id);
    setInGroups(next);
    try { await api('PUT', `/stories/${story.id}/groups`, { group_ids: next }); } catch (e) { setInGroups(old); toast(message(e)); }
  };
  const save = async () => {
    setBusy(true);
    try { const s = await api<Story>('PUT', `/stories/${story.id}`, f); onChange(pw ? await api('POST', `/stories/${story.id}/password`, { password: pw }) : s); onClose(); } catch (e) { toast(message(e)); setBusy(false); }
  };
  return <Sheet title={t('Settings')} onClose={onClose} foot={<Btn kind="main" busy={busy} onClick={save}>{t('Save')}</Btn>}>
    <Field label={t('Title')}><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
    <Field label={t('Description')} hint={t('Shown when the link is shared and on the group page.')}><textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
    <Field label="Link" hint={f.slug !== story.slug && story.published ? t('Careful: the old link will stop working.') : `${location.host}/${f.slug}`}><input value={f.slug} autoCapitalize="none" onChange={(e) => setF({ ...f, slug: slugify(e.target.value) })} /></Field>
    {onCover && <div className="cover-pick">{story.cover_asset_id && <img src={libraryMedia.thumb(story.cover_asset_id)} alt="" />}<Btn onClick={onCover}>{story.cover_asset_id ? t('Change cover') : t('Choose cover')}</Btn>{story.cover_asset_id && <Btn onClick={() => put({ cover_asset_id: null })}>{t('Use the first photo')}</Btn>}</div>}
    <h3>{t('Access')}</h3>
    <Field label={story.has_password ? t('Change password') : t('Password (optional)')}><input value={pw} autoComplete="off" autoCapitalize="none" onChange={(e) => setPw(e.target.value)} /></Field>
    {(pw || story.has_password) && <div className="pair">{pw && <Btn kind="main" onClick={() => password(pw)}>{t('Save password')}</Btn>}{story.has_password && <Btn onClick={() => password(null)}>{t('Remove password')}</Btn>}</div>}
    <Toggle label={t('Accept photos from visitors')} hint={story.has_password ? t('They wait for your approval.') : t('Needs a password.')} checked={story.contributions_enabled} disabled={!story.has_password} onChange={(v) => put({ contributions_enabled: v })} />
    {!!groups.data?.length && inGroups && <fieldset className="checks"><legend>{t('Groups')}</legend>{groups.data.map((g) => <label key={g.id}><input type="checkbox" checked={inGroups.includes(g.id)} onChange={(e) => setGroup(g.id, e.target.checked)} /><span>{g.name}</span></label>)}</fieldset>}
    <h3>{t('Immich albums')}</h3>
    <Choice label={t('When the imported albums get new photos')} value={story.sync_mode} options={[['notify', t('Tell me')], ['auto', t('Add right away')], ['manual', t('Ignore')]]} onChange={(sync_mode) => put({ sync_mode })} />
  </Sheet>;
}

export function PublishSheet({ story, onChange, onClose }: { story: Story; onChange: (s: Story) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false), url = `${location.origin}/${story.slug}`;
  const set = async (published: boolean) => { setBusy(true); try { onChange(await api('POST', `/stories/${story.id}/publish`, { published })); } catch (e) { toast(message(e)); } setBusy(false); };
  return <Sheet title={story.published ? t('Published') : t('Publish')} onClose={onClose}>
    <p>{story.published ? (story.has_password ? t('Opens with the link and the password.') : t('Anyone with the link can see it.')) : story.has_password ? t('It will be visible to anyone who has the link and the password.') : t('It will be visible to anyone with the link. You can set a password in the settings.')}</p>
    {story.published ? <><input readOnly value={url} aria-label="Link" onFocus={(e) => e.target.select()} /><Btn kind="main" icon="share" className="wide" onClick={async () => { const r = await share(story.title, url); if (r !== 'shared') toast(r === 'copied' ? t('Link copied') : t('Copy the link by hand')); }}>{t('Share link')}</Btn><a className="btn wide" href={`/${story.slug}`} target="_blank" rel="noreferrer">{t('Open')}</a><Btn kind="plain" busy={busy} onClick={() => set(false)}>{t('Unpublish')}</Btn></>
      : <Btn kind="main" className="wide" busy={busy} onClick={() => set(true)}>{t('Publish')}</Btn>}
  </Sheet>;
}
