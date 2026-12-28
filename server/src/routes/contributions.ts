import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fail, openStory, ownStory } from '../access.ts';
import { notify } from '../content.ts';
import { all, one, run } from '../db.ts';
import { env } from '../env.ts';
import { immich } from '../immich.ts';

const dir = path.join(env.dataDir, 'uploads');
fs.mkdirSync(dir, { recursive: true });
const CHUNK = 16 * 1024 * 1024; // folgado abaixo dos 100 MB por pedido da Cloudflare
type Upload = { id: string; story_id: string; original_name: string; mime_type: string; size: number; modified_at: string | null; uploader_name: string | null };
type Contribution = { id: string; story_id: string; immich_asset_id: string | null; mime_type: string; status: string };

function contribStory(req: FastifyRequest, slug: string) {
  const s = openStory(req, slug);
  if (!s.published || !s.password_hash || !s.contributions_enabled) fail(400, 'Esta story não aceita contribuições');
  return s;
}

export default async function (app: FastifyInstance) {
  // As partes chegam como fluxo binário e vão directas para disco.
  app.addContentTypeParser('application/octet-stream', { bodyLimit: CHUNK + 1024 }, (_req, payload, done) => done(null, payload));

  const find = (req: FastifyRequest, slug: string, id: string) => {
    const s = contribStory(req, slug);
    return { s, u: one<Upload>('SELECT * FROM uploads WHERE id = ? AND story_id = ?', id, s.id) ?? fail(404, 'Envio não encontrado') };
  };

  app.post<{ Params: { slug: string }; Body: Record<string, any> }>('/public/:slug/uploads', { config: { rateLimit: { max: 100, timeWindow: '10 minutes' } } }, async (req) => {
    const s = contribStory(req, req.params.slug), b = req.body || {}, size = Number(b.size);
    if (!/^(image|video)\//.test(String(b.mime))) fail(415, 'Só são aceites fotos e vídeos');
    if (!Number.isInteger(size) || size <= 0) fail(400, 'Ficheiro vazio');
    if (size > env.contribMaxBytes) fail(413, `Ficheiro demasiado grande (máximo ${env.contribMaxBytes / 1048576} MB)`);
    const id = randomUUID(), at = new Date(Number(b.modified) || Date.now());
    await fsp.writeFile(path.join(dir, id), '');
    run('INSERT INTO uploads (id, story_id, original_name, mime_type, size, modified_at, uploader_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, s.id, path.basename(String(b.name || 'foto')).slice(0, 200), String(b.mime).slice(0, 100), size, (Number.isNaN(+at) ? new Date() : at).toISOString(), String(b.uploader_name || '').trim().slice(0, 80) || null, Date.now());
    return { id, chunk: 8 * 1024 * 1024 };
  });

  app.put<{ Params: { slug: string; id: string }; Querystring: { offset?: string } }>('/public/:slug/uploads/:id', { config: { rateLimit: { max: 2000, timeWindow: '10 minutes' } } }, async (req) => {
    const { u } = find(req, req.params.slug, req.params.id);
    const file = path.join(dir, u.id), have = (await fsp.stat(file)).size, offset = Number(req.query.offset);
    if (offset > have || !Number.isInteger(offset) || offset < 0) fail(409, 'Parte fora de ordem');
    let written = offset;
    await fsp.truncate(file, offset); // uma parte repetida substitui a tentativa anterior
    await pipeline(req.body as Readable, async function* (src: AsyncIterable<Buffer>) {
      for await (const c of src) {
        written += c.length;
        if (written > u.size || written - offset > CHUNK) fail(413, 'Parte demasiado grande');
        yield c;
      }
    }, fs.createWriteStream(file, { flags: 'r+', start: offset }));
    return { received: written };
  });

  app.post<{ Params: { slug: string; id: string } }>('/public/:slug/uploads/:id/complete', async (req, reply) => {
    const { s, u } = find(req, req.params.slug, req.params.id), file = path.join(dir, u.id);
    if ((await fsp.stat(file)).size !== u.size) fail(409, 'O envio ficou incompleto');
    const assetId = await immich.upload(file, { name: u.original_name, mime: u.mime_type, createdAt: u.modified_at!, deviceAssetId: `contribution-${u.id}` });
    await immich.addToContribAlbum(assetId).catch((e) => console.warn('[contrib] álbum:', e.message));
    const id = randomUUID();
    run('INSERT INTO contributions (id, story_id, immich_asset_id, original_name, mime_type, uploader_name) VALUES (?, ?, ?, ?, ?, ?)', id, s.id, assetId, u.original_name, u.mime_type, u.uploader_name);
    run('DELETE FROM uploads WHERE id = ?', u.id);
    await fsp.rm(file, { force: true });
    notify(s.created_by, 'new_contribution', { story_id: s.id, story_title: s.title, story_slug: s.slug, author_name: u.uploader_name || 'Alguém' });
    return reply.code(201).send({ id, status: 'pending' });
  });

  // ── Revisão, no editor ──────────────────────────────────────────
  app.get<{ Params: { id: string }; Querystring: { status?: string } }>('/stories/:id/contributions', async (req) =>
    all('SELECT * FROM contributions WHERE story_id = ? AND status = COALESCE(?, status) ORDER BY uploaded_at DESC', ownStory(req, req.params.id).id, req.query.status || null));

  const mine = (req: FastifyRequest, id: string, cid: string) => {
    ownStory(req, id);
    return one<Contribution>('SELECT * FROM contributions WHERE id = ? AND story_id = ?', cid, id) ?? fail(404, 'Contribuição não encontrada');
  };
  app.patch<{ Params: { id: string; cid: string }; Body: { status?: string } }>('/stories/:id/contributions/:cid', async (req) => {
    const c = mine(req, req.params.id, req.params.cid), status = req.body?.status;
    if (status !== 'approved' && status !== 'rejected') return fail(400, 'Estado inválido');
    run('UPDATE contributions SET status = ? WHERE id = ?', status, c.id);
    if (status === 'approved' && c.immich_asset_id) run("INSERT OR IGNORE INTO story_assets (story_id, asset_id, album_id) VALUES (?, ?, 'contribution')", c.story_id, c.immich_asset_id);
    return { id: c.id, status };
  });
  app.delete<{ Params: { id: string; cid: string } }>('/stories/:id/contributions/:cid', async (req) => {
    run('DELETE FROM contributions WHERE id = ?', mine(req, req.params.id, req.params.cid).id);
    return { ok: true };
  });
}

export async function cleanUploads() {
  const old = all<{ id: string }>('SELECT id FROM uploads WHERE created_at < ?', Date.now() - 86_400_000);
  for (const { id } of old) { await fsp.rm(path.join(dir, id), { force: true }); run('DELETE FROM uploads WHERE id = ?', id); }
}
