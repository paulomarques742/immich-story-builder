import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { blockAssets, canEdit, currentUser, fail, findGroup, grant, groupOpen, openStory, publicStory, storyAssets, storyUnlocked } from '../access.ts';
import { notify, readBlocks } from '../content.ts';
import { all, one, parseJson, run, type Story } from '../db.ts';
import { sendImage, sendStream, SIZES, type Size } from '../immich.ts';
import { mapPlaces } from '../lib/places.ts';
import { getMeta, publicMeta, readMeta } from '../meta.ts';

type S = { Params: { slug: string } };
type A = { Params: { slug: string; asset: string } };
const unlockLimit = { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } };
const visitor = (req: FastifyRequest) => String(req.headers['x-visitor'] || '').trim().slice(0, 128);

function assetOf(req: FastifyRequest<A>) {
  const s = openStory(req, req.params.slug);
  if (!storyAssets(s).has(req.params.asset)) fail(403, 'This photo isn’t part of the story');
  return s;
}
const imageCache = (s: Story) => (s.password_hash || !s.published ? 'private, max-age=604800' : 'public, max-age=604800');

export default async function (app: FastifyInstance) {
  app.get<S>('/public/:slug', async (req) => {
    const s = publicStory(req, req.params.slug);
    const theme = parseJson<{ id?: string } | null>(s.theme, null);
    const head = { slug: s.slug, title: s.title, theme, has_password: !!s.password_hash };
    if (!storyUnlocked(req, s)) return { story: head, locked: true };

    const list = readBlocks(s.id), shown = blockAssets(list);
    const meta = publicMeta(await getMeta(storyAssets(s), 3000));
    // Dos mapas saem só os lugares já juntos, com a precisão que o autor escolheu.
    const blocks = await Promise.all(list.map(async (b) => {
      if (b.type !== 'map') return b;
      const { asset_ids, resolved_markers, ...c } = b.content;
      if (c.mode !== 'auto') return { ...b, content: c };
      const extra = c.source === 'chosen' ? publicMeta(await getMeta(asset_ids ?? [], 1500)) : {};
      const { places, route } = mapPlaces(b.content, shown, { ...extra, ...meta });
      return { ...b, content: { ...c, lat: null, lng: null, places, route: c.show_route ? route : [] } };
    }));
    // A localização exacta das fotos não sai para o público: só o tema Percurso a usa, e arredondada a ~1 km.
    for (const m of Object.values(meta)) {
      const show = theme?.id === 'percurso' && m.lat != null && m.lng != null;
      m.lat = show ? Math.round(m.lat! * 100) / 100 : null;
      m.lng = show ? Math.round(m.lng! * 100) / 100 : null;
      if (theme?.id !== 'percurso') m.city = m.country = null;
    }
    const count = (sql: string) => Object.fromEntries(all<{ asset_id: string; n: number }>(sql, s.id).map((r) => [r.asset_id, r.n]));
    return {
      locked: false,
      story: { ...head, description: s.description, cover_asset_id: s.cover_asset_id, published: !!s.published, contributions: !!(s.contributions_enabled && s.password_hash && s.published), can_edit: canEdit(currentUser(req), s) ? s.id : null },
      blocks, meta,
      likes: count('SELECT asset_id, COUNT(*) AS n FROM likes WHERE story_id = ? GROUP BY asset_id'),
      comments: count('SELECT asset_id, COUNT(*) AS n FROM comments WHERE story_id = ? AND approved = 1 GROUP BY asset_id'),
      liked: visitor(req) ? all<{ asset_id: string }>('SELECT asset_id FROM likes WHERE story_id = ? AND fingerprint = ?', s.id, visitor(req)).map((r) => r.asset_id) : [],
    };
  });

  app.post<S & { Body: { password?: string } }>('/public/:slug/unlock', unlockLimit, async (req, reply) => {
    const s = publicStory(req, req.params.slug);
    if (s.password_hash && !(await bcrypt.compare(String(req.body?.password || ''), s.password_hash))) fail(401, 'Wrong password');
    grant(req, reply, 's', s);
    return { ok: true };
  });

  // Os caminhos mantêm-se iguais aos da versão 1: há pré-visualizações de links antigas que os usam.
  app.get<A & { Querystring: { size?: string } }>('/public/:slug/assets/:asset/thumb', (req, reply) => {
    const s = assetOf(req);
    return sendImage(req, reply, req.params.asset, SIZES.includes(req.query.size as Size) ? req.query.size as Size : 'thumbnail', imageCache(s));
  });
  app.get<A>('/public/:slug/assets/:asset/video', (req, reply) => { assetOf(req); return sendStream(req, reply, req.params.asset, 'video'); });
  app.get<A & { Querystring: { download?: string } }>('/public/:slug/assets/:asset/original', (req, reply) => {
    assetOf(req); return sendStream(req, reply, req.params.asset, 'original', !!req.query.download);
  });

  // ── Pessoas ─────────────────────────────────────────────────────
  const peopleOf = (s: Story) => {
    const people = new Map<string, { id: string; name: string; assets: string[] }>();
    for (const m of readMeta(storyAssets(s)).values()) {
      for (const p of parseJson<{ id: string; name: string }[]>(m.people, [])) {
        const e = people.get(p.id) ?? { ...p, assets: [] };
        e.assets.push(m.asset_id); people.set(p.id, e);
      }
    }
    return people;
  };
  app.get<S>('/public/:slug/people', async (req) =>
    [...peopleOf(openStory(req, req.params.slug)).values()].sort((a, b) => Number(!!b.name) - Number(!!a.name) || b.assets.length - a.assets.length));
  app.get<{ Params: { slug: string; person: string } }>('/public/:slug/people/:person/thumb', (req, reply) => {
    const s = openStory(req, req.params.slug);
    if (!peopleOf(s).has(req.params.person)) fail(403, 'This person isn’t in the story');
    return sendImage(req, reply, req.params.person, 'person', imageCache(s));
  });

  // ── Comentários e gostos ────────────────────────────────────────
  app.get<A>('/public/:slug/comments/:asset', async (req) =>
    all('SELECT id, author_name, body, created_at FROM comments WHERE story_id = ? AND asset_id = ? AND approved = 1 ORDER BY created_at ASC',
      openStory(req, req.params.slug).id, req.params.asset));

  app.post<A & { Body: { author_name?: string; body?: string } }>('/public/:slug/comments/:asset', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const s = req.params.asset === '__story__' ? openStory(req, req.params.slug) : assetOf(req);
    const author = String(req.body?.author_name || '').trim().slice(0, 80), body = String(req.body?.body || '').trim().slice(0, 2000);
    if (!author || !body) return fail(400, 'Write your name and the comment');
    const id = randomUUID();
    run('INSERT INTO comments (id, story_id, asset_id, author_name, body) VALUES (?, ?, ?, ?, ?)', id, s.id, req.params.asset, author, body);
    notify(s.created_by, 'new_comment', { story_id: s.id, story_title: s.title, story_slug: s.slug, comment_id: id, asset_id: req.params.asset, author_name: author, body: body.slice(0, 120) });
    return reply.code(201).send(one('SELECT id, author_name, body, created_at FROM comments WHERE id = ?', id));
  });

  app.put<A & { Body: { liked?: boolean } }>('/public/:slug/likes/:asset', { config: { rateLimit: { max: 200, timeWindow: '10 minutes' } } }, async (req) => {
    const s = assetOf(req), fp = visitor(req) || fail(400, 'Missing visitor');
    if (req.body?.liked) run('INSERT OR IGNORE INTO likes (id, story_id, asset_id, fingerprint) VALUES (?, ?, ?, ?)', randomUUID(), s.id, req.params.asset, fp);
    else run('DELETE FROM likes WHERE story_id = ? AND asset_id = ? AND fingerprint = ?', s.id, req.params.asset, fp);
    return one('SELECT COUNT(*) AS count FROM likes WHERE story_id = ? AND asset_id = ?', s.id, req.params.asset);
  });

  // ── Página de grupo ─────────────────────────────────────────────
  app.get<S>('/g/:slug', async (req, reply) => {
    const g = findGroup(req.params.slug);
    const info = { name: g.name, description: g.description, slug: g.slug };
    if (!groupOpen(req, g)) return { group: { name: g.name, slug: g.slug }, locked: true };
    grant(req, reply, 'g', g);
    const stories = all<{ slug: string; cover: string | null }>(`
      SELECT s.slug, s.title, s.description, s.created_at, gs.added_at,
        COALESCE(s.cover_asset_id,
          (SELECT json_extract(b.content, '$.asset_id') FROM blocks b WHERE b.story_id = s.id AND b.type = 'hero'
             AND json_extract(b.content, '$.asset_id') != '' ORDER BY b.position LIMIT 1),
          (SELECT json_extract(b.content, '$.asset_ids[0]') FROM blocks b WHERE b.story_id = s.id AND b.type = 'grid' ORDER BY b.position LIMIT 1)) AS cover
      FROM share_group_stories gs JOIN stories s ON s.id = gs.story_id
      WHERE gs.group_id = ? AND s.published = 1 ORDER BY gs.added_at DESC, s.created_at DESC`, g.id);
    const meta = await getMeta(stories.map((s) => s.cover).filter((x): x is string => !!x), 1500);
    return { group: info, locked: false, stories: stories.map((s) => ({ ...s, color: (s.cover && meta.get(s.cover)?.color) || null })) };
  });
  app.post<S & { Body: { password?: string } }>('/g/:slug/unlock', unlockLimit, async (req, reply) => {
    const g = findGroup(req.params.slug);
    if (g.password_hash && !(await bcrypt.compare(String(req.body?.password || ''), g.password_hash))) fail(401, 'Wrong password');
    grant(req, reply, 'g', g);
    return { ok: true };
  });
}
