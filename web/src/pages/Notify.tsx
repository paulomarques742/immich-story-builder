import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { message } from '../lib/api.ts';
import { canPush, install, installed, installer, isIos, isOn, turnOff, turnOn, type Topic } from '../lib/push.ts';
import { Btn, Icon, Sheet, toast } from '../ui.tsx';
import { rich, t } from '../lib/i18n.ts';

/** O browser instala a aplicação descrita no manifesto da página: o da story ou o do grupo. */
export function useApp(t: Topic) {
  useEffect(() => {
    const link = document.querySelector('link[rel=manifest]')!, icon = document.querySelector('link[rel=apple-touch-icon]')!;
    const set = (m: string, i: string) => { if (link.getAttribute('href') !== m) link.setAttribute('href', m); if (icon.getAttribute('href') !== i) icon.setAttribute('href', i); };
    set(`/api/app/${t.kind}/${t.slug}/manifest`, `/api/app/${t.kind}/${t.slug}/icon/180`);
    return () => set('/manifest.webmanifest', '/icon-180.png');
  }, [t.kind, t.slug]);
}

export function useNotify(t: Topic) {
  const [on, setOn] = useState(false), [open, setOpen] = useState(false);
  useEffect(() => { let live = true; setOn(false); isOn({ kind: t.kind, slug: t.slug }).then((v) => { if (live) setOn(v); }).catch(() => {}); return () => { live = false; }; }, [t.kind, t.slug]);
  const show = useCallback(() => setOpen(true), []);
  return { on, show, sheet: open && <NotifySheet topic={t} on={on} setOn={setOn} onClose={() => setOpen(false)} /> };
}

function NotifySheet({ topic, on, setOn, onClose }: { topic: Topic; on: boolean; setOn: (v: boolean) => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false), [denied, setDenied] = useState(canPush() && Notification.permission === 'denied'), canInstall = useSyncExternalStore(installer.subscribe, installer.get);
  const group = topic.kind === 'g', app = installed();
  const act = (f: () => Promise<void>) => async () => { setBusy(true); try { await f(); } catch (e) { toast(message(e)); } setBusy(false); };
  const enable = act(async () => {
    const r = await turnOn(topic);
    if (r === 'on') { setOn(true); toast(t('Notifications are on')); onClose(); } else if (r === 'denied') setDenied(true);
  });
  const disable = act(async () => { await turnOff(topic); setOn(false); toast(t('Notifications are off')); onClose(); });
  const add = act(async () => { await install(); });

  if (on) return <Sheet title={t('Notifications are on')} onClose={onClose} foot={<Btn busy={busy} onClick={disable}>{t('Turn off notifications')}</Btn>}><p>{t(group ? 'This device gets a notification when there are new photos in this group.' : 'This device gets a notification when there are new photos in this story.')}</p></Sheet>;
  // No iPhone e no iPad só as aplicações no ecrã principal podem receber avisos.
  if (isIos && !app) return <Sheet title={t('Get notifications')} onClose={onClose}>
    <p>{t(group ? 'On iPhone and iPad, notifications work after you add the group to the home screen:' : 'On iPhone and iPad, notifications work after you add the story to the home screen:')}</p>
    <ol className="steps"><li>{rich('In Safari, tap {icon} {share}.', { icon: <Icon name="share" size={20} />, share: <strong>{t('Share')}</strong> })}</li><li>{rich('Choose {add}.', { add: <strong>{t('Add to Home Screen')}</strong> })}</li><li>{t('Open it from the new icon and tap the bell again.')}</li></ol>
  </Sheet>;
  if (!canPush()) return <Sheet title={t('Get notifications')} onClose={onClose}><p>{app ? t('This device needs a newer system version to get notifications.') : t('This browser doesn’t support notifications. Open the link in Chrome, Edge, Firefox or Safari.')}</p></Sheet>;
  if (denied) return <Sheet title={t('Notifications are blocked')} onClose={onClose}><p>{t(app ? 'Notifications from this site are blocked. Allow them in the device settings and come back here.' : 'Notifications from this site are blocked. Allow them in the browser settings and come back here.')}</p></Sheet>;
  return <Sheet title={t('Get notifications')} onClose={onClose} foot={<Btn kind="main" icon="bell" busy={busy} onClick={enable}>{t('Turn on notifications')}</Btn>}>
    <p>{t(group ? 'Get a notification on this device when there are new photos in this group.' : 'Get a notification on this device when there are new photos in this story.')}</p>
    {canInstall && !app && <div className="install"><p>{t(group ? 'You can also install the group, to open it like an app.' : 'You can also install the story, to open it like an app.')}</p><Btn icon="download" disabled={busy} onClick={add}>{t('Install')}</Btn></div>}
  </Sheet>;
}
