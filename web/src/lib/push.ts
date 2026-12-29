import { api, get } from './api.ts';
import { t } from './i18n.ts';

/** Uma story (`s`) ou um grupo (`g`): cada um é uma aplicação instalável com os seus próprios avisos. */
export type Topic = { kind: 's' | 'g'; slug: string };
const pathOf = (t: Topic) => (t.kind === 'g' ? `/g/${t.slug}` : `/${t.slug}`);
const apiOf = (t: Topic) => (t.kind === 'g' ? `/g/${t.slug}/push` : `/public/${t.slug}/push`);

export const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const installed = () => matchMedia('(display-mode: standalone)').matches || !!(navigator as { standalone?: boolean }).standalone;
export const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

type InstallEvent = Event & { prompt: () => Promise<{ outcome: string }> };
let ready: InstallEvent | null = null;
const listeners = new Set<() => void>();
/** O browser só oferece a instalação uma vez, cedo: guarda-se para o botão. */
export function watchInstall() {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ready = e as InstallEvent; listeners.forEach((f) => f()); });
  addEventListener('appinstalled', () => { ready = null; listeners.forEach((f) => f()); });
}
export const installer = { subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; }, get: () => !!ready };
export async function install() {
  const e = ready;
  ready = null; listeners.forEach((f) => f());
  return e ? (await e.prompt()).outcome === 'accepted' : false;
}

// getRegistration devolve também âmbitos mais curtos (/g/casa serve /g/casa2): confirma-se que é o próprio.
async function registration(t: Topic) {
  const r = await navigator.serviceWorker.getRegistration(pathOf(t));
  return r && new URL(r.scope).pathname === pathOf(t) ? r : undefined;
}
const tell = (t: Topic, s: PushSubscription) => api('POST', apiOf(t), s.toJSON());

/** Diz se este aparelho já recebe avisos e, se sim, confirma-o ao servidor (a password pode ter mudado). */
export async function isOn(t: Topic) {
  if (!canPush() || Notification.permission !== 'granted') return false;
  const s = await (await registration(t))?.pushManager.getSubscription();
  if (!s) return false;
  await tell(t, s).catch(() => {});
  return true;
}

export async function turnOn(topic: Topic): Promise<'on' | 'denied' | 'dismissed'> {
  // Primeiro a permissão: o Safari só a pede em resposta directa ao toque.
  const p = await Notification.requestPermission();
  if (p !== 'granted') return p === 'denied' ? 'denied' : 'dismissed';
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: pathOf(topic) }), sw = reg.active ?? reg.waiting ?? reg.installing!;
  if (sw.state !== 'activated') await new Promise<void>((done, fail) => sw.addEventListener('statechange', () => { if (sw.state === 'activated') done(); else if (sw.state === 'redundant') fail(new Error(t('Notifications couldn’t be turned on'))); }));
  const { key } = await get<{ key: string }>('/push/key');
  const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const s = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw }).catch(() => { throw new Error(t('This browser’s notification service didn’t respond')); });
  try { await tell(topic, s); } catch (e) { await s.unsubscribe(); throw e; }
  return 'on';
}

export async function turnOff(t: Topic) {
  const reg = await registration(t), s = await reg?.pushManager.getSubscription();
  if (s) { await api('POST', '/push/off', { endpoint: s.endpoint }); await s.unsubscribe(); }
  await reg?.unregister();
}
