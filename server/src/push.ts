import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import { fail, stamp, storyAssets } from './access.ts';
import { all, one, parseJson, run, type Group, type Story } from './db.ts';
import { env, type Lang } from './env.ts';
import { t } from './i18n.ts';
import { readMeta } from './meta.ts';

export type Kind = 's' | 'g';
type Sub = { endpoint: string; p256dh: string; auth: string; lang: Lang | null };
/** O texto depende da língua de quem recebe. */
type Message = { title: string; body: (l: Lang) => string; url: string; tag: string };

// Criadas na primeira vez e guardadas com os dados: mudá-las invalidava todas as subscrições.
let vapid: { publicKey: string; privateKey: string } | undefined;
export function vapidKeys() {
  if (vapid) return vapid;
  const row = one<{ value: string }>("SELECT value FROM settings WHERE key = 'vapid'");
  vapid = row ? JSON.parse(row.value) : generateVAPIDKeys();
  if (!row) run("INSERT INTO settings (key, value) VALUES ('vapid', ?)", JSON.stringify(vapid));
  return vapid!;
}

// O endereço vem do browser e é este servidor que lhe faz pedidos: só serviços de push conhecidos, nunca a rede de casa.
const HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.services\.mozilla\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/;
function validEndpoint(s: unknown): s is string {
  if (typeof s !== 'string' || s.length > 1000) return false;
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' && !u.port && !u.username && HOSTS.test(u.hostname)) || (!!env.pushTestOrigin && u.origin === env.pushTestOrigin);
  } catch { return false; }
}
const bytes = (s: unknown) => (typeof s === 'string' && /^[\w-]+=*$/.test(s) ? Buffer.from(s, 'base64url').length : 0);

export function subscribe(kind: Kind, row: { id: string; password_hash: string | null }, body: any, lang: Lang | null = null) {
  const { endpoint, keys } = body ?? {};
  if (!validEndpoint(endpoint) || bytes(keys?.p256dh) !== 65 || bytes(keys?.auth) !== 16) return fail(400, 'This browser doesn’t support notifications');
  const n = one<{ n: number }>('SELECT COUNT(*) AS n FROM push_subs WHERE kind = ? AND target_id = ? AND endpoint != ?', kind, row.id, endpoint)!.n;
  if (n >= 2000) return fail(409, 'No more notifications can be turned on here');
  run(`INSERT INTO push_subs (endpoint, kind, target_id, p256dh, auth, stamp, lang) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET kind = excluded.kind, target_id = excluded.target_id, p256dh = excluded.p256dh, auth = excluded.auth, stamp = excluded.stamp, lang = excluded.lang`,
  endpoint, kind, row.id, keys.p256dh, keys.auth, stamp(row.password_hash), lang);
}
export const unsubscribe = (endpoint: unknown) => { run('DELETE FROM push_subs WHERE endpoint = ?', String(endpoint ?? '')); };

async function send(s: Sub, payload: string) {
  const { publicKey, privateKey } = vapidKeys();
  for (let tries = 0; ; tries++) {
    try {
      const d = generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
        { TTL: 3 * 86_400, vapidDetails: { subject: env.publicUrl || 'https://localhost', publicKey, privateKey } });
      const { 'Content-Length': _, ...headers } = d.headers as Record<string, string>;
      const res = await fetch(s.endpoint, { method: 'POST', headers, body: new Uint8Array(d.body!), redirect: 'error', signal: AbortSignal.timeout(15_000) });
      await res.arrayBuffer();
      if (res.ok) return true;
      if (res.status === 404 || res.status === 410) { unsubscribe(s.endpoint); return false; } // desinstalou ou retirou a permissão
      if (res.status !== 429 && res.status < 500) throw Object.assign(new Error(`refused (${res.status})`), { final: true });
      throw new Error(`HTTP ${res.status}`);
    } catch (e: any) {
      if (e.final || tries >= 2) { console.warn('[push]', new URL(s.endpoint).hostname, e.message); return false; }
      await new Promise((r) => setTimeout(r, env.pushRetryMs * 4 ** tries));
    }
  }
}

async function broadcast(kind: Kind, row: { id: string; password_hash: string | null }, m: Message) {
  // Quem se inscreveu antes de a password mudar só volta a receber depois de entrar com a nova.
  const subs = all<Sub>('SELECT * FROM push_subs WHERE kind = ? AND target_id = ? AND stamp = ?', kind, row.id, stamp(row.password_hash));
  const payload = (lang: Lang) => JSON.stringify({ ...m, body: m.body(lang), lang });
  let ok = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { for (let s = subs.pop(); s; s = subs.pop()) if (await send(s, payload(s.lang ?? env.lang))) ok++; }));
  if (ok) console.log(`[push] "${m.title}": ${m.body('en').replaceAll('\n', '; ')} (${ok})`);
}

const state = (kind: Kind, id: string) => {
  const r = one<{ rev: number; seen: string }>('SELECT rev, seen FROM push_state WHERE kind = ? AND id = ?', kind, id);
  return r && { rev: r.rev, seen: new Set(parseJson<string[]>(r.seen, [])) };
};
const save = (kind: Kind, id: string, rev: number, seen: Iterable<string>) =>
  run('INSERT INTO push_state (kind, id, rev, seen) VALUES (?, ?, ?, ?) ON CONFLICT(kind, id) DO UPDATE SET rev = excluded.rev, seen = excluded.seen', kind, id, rev, JSON.stringify([...seen]));

function count(ids: string[]) {
  const videos = [...readMeta(ids).values()].filter((m) => m.type === 'VIDEO').length, n = ids.length;
  const key = !videos ? (n === 1 ? '1 new photo' : '{n} new photos') : videos < n ? '{n} new photos and videos' : n === 1 ? '1 new video' : '{n} new videos';
  return (l: Lang) => t(l, key, { n });
}

/**
 * Compara o que está publicado com o que já foi anunciado. Só anuncia depois de uns minutos sem alterações, para
 * uma sessão de edição dar um aviso e não vinte. A primeira passagem por cada story ou grupo é ponto de partida.
 */
export async function pushOnce() {
  run("DELETE FROM push_subs WHERE (kind = 's' AND target_id NOT IN (SELECT id FROM stories)) OR (kind = 'g' AND target_id NOT IN (SELECT id FROM share_groups))");
  run("DELETE FROM push_state WHERE (kind = 's' AND id NOT IN (SELECT id FROM stories)) OR (kind = 'g' AND id NOT IN (SELECT id FROM share_groups))");
  const calm = `-${env.pushQuietMinutes} minutes`, jobs: (() => Promise<void>)[] = [];
  const news = new Map<string, { fresh: string[]; text: (l: Lang) => string }>();

  for (const s of all<Story>("SELECT * FROM stories WHERE published = 1 AND updated_at <= datetime('now', ?)", calm)) {
    const old = state('s', s.id);
    if (old?.rev === s.rev) continue;
    const ids = [...storyAssets(s)], fresh = old ? ids.filter((id) => !old.seen.has(id)) : [];
    save('s', s.id, s.rev, new Set([...(old?.seen ?? []), ...ids]));
    if (!fresh.length) continue;
    const text = count(fresh);
    news.set(s.id, { fresh, text });
    jobs.push(() => broadcast('s', s, { title: s.title, body: text, url: `/${s.slug}?photo=${fresh[0]}`, tag: `s-${s.id}` }));
  }

  for (const g of all<Group>('SELECT * FROM share_groups')) {
    const members = all<Story & { calm: number }>(`SELECT s.*, (s.updated_at <= datetime('now', ?) AND gs.added_at <= datetime('now', ?)) AS calm
      FROM share_group_stories gs JOIN stories s ON s.id = gs.story_id WHERE gs.group_id = ? AND s.published = 1`, calm, calm, g.id);
    const old = state('g', g.id);
    if (!old) { save('g', g.id, 0, members.map((s) => s.id)); continue; }
    const added = members.filter((s) => s.calm && !old.seen.has(s.id)), grown = members.filter((s) => old.seen.has(s.id) && news.has(s.id));
    if (added.length) save('g', g.id, 0, [...old.seen, ...added.map((s) => s.id)]);
    const lines = [...added.map((s) => (l: Lang) => t(l, 'New story: {title}', { title: s.title })), ...grown.map((s) => (l: Lang) => t(l, '{news} in {title}', { news: news.get(s.id)!.text(l), title: s.title }))];
    if (!lines.length) continue;
    const only = lines.length === 1 ? added[0] ?? grown[0]! : null, photo = only && news.get(only.id)?.fresh[0];
    const url = `/g/${g.slug}${only ? `/${only.slug}` : ''}${photo && !added.length ? `?photo=${photo}` : ''}`;
    jobs.push(() => broadcast('g', g, { title: g.name, body: (l) => [...lines.slice(0, 4).map((f) => f(l)), ...(lines.length > 4 ? [t(l, 'and {n} more', { n: lines.length - 4 })] : [])].join('\n'), url, tag: `g-${g.id}` }));
  }
  for (const job of jobs) await job();
}
