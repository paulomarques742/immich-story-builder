import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { fail, findGroup, openGroup, openStory } from '../access.ts';
import { one, type Story } from '../db.ts';
import { env, type Lang } from '../env.ts';
import { langOf } from '../i18n.ts';
import { cachedImage } from '../immich.ts';
import { subscribe, unsubscribe, vapidKeys, type Kind } from '../push.ts';

export const COVER = `COALESCE(s.cover_asset_id, (SELECT json_extract(b.content, '$.asset_id') FROM blocks b
  WHERE b.story_id = s.id AND b.type = 'hero' AND json_extract(b.content, '$.asset_id') != '' ORDER BY b.position LIMIT 1))`;
/** Story aberta mais recente de um grupo sem password: a sua capa pode aparecer em público. */
export const groupCover = (g: { id: string; password_hash: string | null }) => (g.password_hash ? undefined : one<{ slug: string; cover: string | null }>(
  `SELECT s.slug, ${COVER} AS cover FROM share_group_stories gs JOIN stories s ON s.id = gs.story_id
    WHERE gs.group_id = ? AND s.published = 1 AND s.password_hash IS NULL ORDER BY gs.added_at DESC LIMIT 1`, g.id));

/** O que identifica a story ou o grupo como aplicação instalada. Só o que já é público: nome e, sem password, capa. */
function appOf(kind: string, slug: string) {
  if (kind === 'g') { const g = findGroup(slug); return { name: g.name, path: `/g/${g.slug}`, cover: groupCover(g)?.cover }; }
  const s = kind === 's' ? one<Story & { cover: string | null }>(`SELECT s.*, ${COVER} AS cover FROM stories s WHERE s.slug = ? AND s.published = 1`, slug) : undefined;
  return s ? { name: s.title, path: `/${s.slug}`, cover: s.password_hash ? null : s.cover } : fail(404, 'Not found');
}

type K = { Params: { kind: string; slug: string } };
type S = { Params: { slug: string } };
const limit = { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } };

export default async function (app: FastifyInstance) {
  app.get<K>('/app/:kind/:slug/manifest', async (req, reply) => {
    const { kind, slug } = req.params, a = appOf(kind, slug);
    reply.type('application/manifest+json').header('cache-control', 'no-cache');
    // Cada story ou grupo é uma aplicação própria: o âmbito é o seu endereço, para se poderem instalar vários.
    return reply.send(JSON.stringify({
      id: a.path, name: a.name, short_name: a.name, lang: env.lang, start_url: a.path, scope: a.path, display: 'standalone', background_color: '#0f3326', theme_color: '#0f3326',
      icons: [192, 512].map((n) => ({ src: `/api/app/${kind}/${slug}/icon/${n}`, sizes: `${n}x${n}`, type: 'image/png' })),
    }));
  });

  app.get<{ Params: K['Params'] & { size: string } }>('/app/:kind/:slug/icon/:size', async (req, reply) => {
    const size = [180, 192, 512].find((n) => String(n) === req.params.size) ?? fail(404, 'Not found');
    const { cover } = appOf(req.params.kind, req.params.slug), own = path.join(env.webDist, 'icon-512.png');
    const file = (cover && await cachedImage(cover, 'preview').catch(() => null)) || own;
    if (file === own && !fs.existsSync(own)) return fail(404, 'Not found');
    const png = await sharp(file).rotate().resize(size, size, { fit: 'cover', position: 'attention' }).png({ palette: true, quality: 90 }).toBuffer();
    return reply.type('image/png').header('cache-control', 'public, max-age=86400').send(png);
  });

  // ── Avisos ──────────────────────────────────────────────────────
  app.get('/push/key', async () => ({ key: vapidKeys().publicKey }));
  const on = (kind: Kind, row: { id: string; password_hash: string | null }, body: unknown, lang: Lang) => { subscribe(kind, row, body, lang); return { ok: true }; };
  app.post<S>('/public/:slug/push', limit, async (req) => {
    const s = openStory(req, req.params.slug);
    return s.published ? on('s', s, req.body, langOf(req)) : fail(400, 'Publish the story first');
  });
  app.post<S>('/g/:slug/push', limit, async (req) => on('g', openGroup(req, req.params.slug), req.body, langOf(req)));
  app.post<{ Body: { endpoint?: string } }>('/push/off', limit, async (req) => { unsubscribe(req.body?.endpoint); return { ok: true }; });
}
