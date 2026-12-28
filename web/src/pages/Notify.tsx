import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { message } from '../lib/api.ts';
import { canPush, install, installed, installer, isIos, isOn, turnOff, turnOn, type Topic } from '../lib/push.ts';
import { Btn, Icon, Sheet, toast } from '../ui.tsx';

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
  const what = topic.kind === 'g' ? 'neste grupo' : 'nesta story', app = installed();
  const act = (f: () => Promise<void>) => async () => { setBusy(true); try { await f(); } catch (e) { toast(message(e)); } setBusy(false); };
  const enable = act(async () => {
    const r = await turnOn(topic);
    if (r === 'on') { setOn(true); toast('Avisos ligados'); onClose(); } else if (r === 'denied') setDenied(true);
  });
  const disable = act(async () => { await turnOff(topic); setOn(false); toast('Avisos desligados'); onClose(); });
  const add = act(async () => { await install(); });

  if (on) return <Sheet title="Avisos ligados" onClose={onClose} foot={<Btn busy={busy} onClick={disable}>Desligar avisos</Btn>}><p>Este aparelho recebe um aviso quando houver fotos novas {what}.</p></Sheet>;
  // No iPhone e no iPad só as aplicações no ecrã principal podem receber avisos.
  if (isIos && !app) return <Sheet title="Receber avisos" onClose={onClose}>
    <p>No iPhone e no iPad, os avisos funcionam depois de juntares {topic.kind === 'g' ? 'o grupo' : 'a story'} ao ecrã principal:</p>
    <ol className="steps"><li>No Safari, toca em <Icon name="share" size={20} /> <strong>Partilhar</strong>.</li><li>Escolhe <strong>Adicionar ao ecrã principal</strong>.</li><li>Abre pelo ícone novo e toca outra vez no sino.</li></ol>
  </Sheet>;
  if (!canPush()) return <Sheet title="Receber avisos" onClose={onClose}><p>{app ? 'Este aparelho precisa de uma versão mais recente do sistema para receber avisos.' : 'Este browser não permite avisos. Abre o link no Chrome, no Edge, no Firefox ou no Safari.'}</p></Sheet>;
  if (denied) return <Sheet title="Avisos bloqueados" onClose={onClose}><p>As notificações deste site estão bloqueadas. Permite-as nas definições do {app ? 'aparelho' : 'browser'} e volta aqui.</p></Sheet>;
  return <Sheet title="Receber avisos" onClose={onClose} foot={<Btn kind="main" icon="bell" busy={busy} onClick={enable}>Ligar avisos</Btn>}>
    <p>Recebe um aviso neste aparelho quando houver fotos novas {what}.</p>
    {canInstall && !app && <div className="install"><p>Podes também instalar {topic.kind === 'g' ? 'o grupo' : 'a story'}, para abrir como uma aplicação.</p><Btn icon="download" disabled={busy} onClick={add}>Instalar</Btn></div>}
  </Sheet>;
}
