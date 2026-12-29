import type { FastifyInstance } from 'fastify';
import { fail, openGroup, storyAssets } from '../access.ts';
import { all, parseJson, type Group, type Story } from '../db.ts';
import { immich, isId, sendImage } from '../immich.ts';
import { langOf } from '../i18n.ts';
import { translate } from '../lib/pt-en.ts';
import { getMeta, publicMeta, readMeta } from '../meta.ts';

type S = { Params: { slug: string } };
const MAX = 600;

/** Cada foto do grupo e a story onde aparece (a mais recente, se estiver em várias). */
function groupAssets(g: Group) {
  const at = new Map<string, Story>();
  for (const s of all<Story>(`SELECT s.* FROM share_group_stories gs JOIN stories s ON s.id = gs.story_id
    WHERE gs.group_id = ? AND s.published = 1 ORDER BY gs.added_at DESC, s.created_at DESC`, g.id)) {
    for (const id of storyAssets(s)) if (!at.has(id)) at.set(id, s);
  }
  return at;
}
const peopleIn = (json: string) => parseJson<{ id: string; name: string }[]>(json, []);

// O Immich ordena a biblioteca inteira por semelhança e não diz quão bom é cada resultado. Contam só as fotos
// do grupo que ficam entre as mais parecidas de toda a biblioteca: sem nada parecido, não aparece nada.
const recent = new Map<string, { at: number; ids: Promise<string[]> }>();
/** `q` já em inglês. */
function similar(q: string, people: string[] = []) {
  const key = [q.toLowerCase(), ...people].join('/'), hit = recent.get(key);
  if (hit && Date.now() - hit.at < 600_000) return hit.ids;
  const ids = people.length ? immich.similar(q, 1, people) : immich.similar(q, 4);
  ids.catch(() => recent.delete(key));
  recent.delete(key); recent.set(key, { at: Date.now(), ids });
  if (recent.size > 30) recent.delete(recent.keys().next().value!);
  return ids;
}
/** Com pessoas escolhidas, contam também as fotos delas que mais se parecem com o texto, mesmo que haja melhores na biblioteca. */
async function similarWith(q: string, people: string[]) {
  const [any, theirs] = await Promise.all([similar(q), similar(q, people)]), top = new Set(any), keep = Math.max(30, Math.ceil(theirs.length / 5));
  return theirs.filter((id, i) => i < keep || top.has(id));
}

export default async function (app: FastifyInstance) {
  app.get<S>('/g/:slug/people', async (req) => {
    const people = new Map<string, { id: string; name: string; count: number }>();
    const meta = await getMeta(groupAssets(openGroup(req, req.params.slug)).keys(), 2500);
    for (const m of meta.values()) for (const p of peopleIn(m.people)) {
      const e = people.get(p.id) ?? { id: p.id, name: p.name, count: 0 };
      e.count++; people.set(p.id, e);
    }
    return [...people.values()].filter((p) => p.name || p.count > 2).sort((a, b) => Number(!!b.name) - Number(!!a.name) || b.count - a.count).slice(0, 80);
  });

  app.get<{ Params: { slug: string; person: string } }>('/g/:slug/people/:person/thumb', (req, reply) => {
    const g = openGroup(req, req.params.slug), { person } = req.params;
    if (!isId(person) || ![...readMeta(groupAssets(g).keys()).values()].some((m) => m.people.includes(person))) fail(403, 'This person isn’t in the group');
    return sendImage(req, reply, person, 'person', `${g.password_hash ? 'private' : 'public'}, max-age=604800`);
  });

  app.get<S & { Querystring: { q?: string; people?: string } }>('/g/:slug/search', { config: { rateLimit: { max: 120, timeWindow: '10 minutes' } } }, async (req) => {
    const assets = groupAssets(openGroup(req, req.params.slug)), meta = await getMeta(assets.keys(), 2500);
    const q = String(req.query.q ?? '').trim().slice(0, 200), people = String(req.query.people ?? '').split(',').filter(isId).slice(0, 10);
    if (!q && !people.length) return fail(400, 'Type what you’re looking for or choose a person');
    const said = translate(q, langOf(req));
    let ids = [...assets.keys()];
    if (people.length) ids = ids.filter((id) => { const m = meta.get(id); return !!m && people.every((p) => m.people.includes(p)); });
    if (q) { const pool = new Set(ids); ids = pool.size ? (await (people.length ? similarWith(said, people) : similar(said))).filter((id) => pool.has(id)) : []; }
    else ids.sort((a, b) => (meta.get(b)?.taken_at ?? '').localeCompare(meta.get(a)?.taken_at ?? ''));
    const shown = ids.slice(0, MAX), out = publicMeta(new Map(shown.flatMap((id) => (meta.has(id) ? [[id, meta.get(id)!] as const] : []))));
    for (const m of Object.values(out)) m.lat = m.lng = m.city = m.country = null;
    return { total: ids.length, items: shown.map((id) => ({ id, slug: assets.get(id)!.slug, title: assets.get(id)!.title })), meta: out };
  });
}
