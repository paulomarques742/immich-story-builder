import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { blockAssets, fail, ownStory, requireUser } from '../access.ts';
import { appendBlocks, checkStorySlug, readBlocks, remember, saveBlocks, slugify, type BlockIn } from '../content.ts';
import { all, one, parseJson, run, type Story } from '../db.ts';
import { env } from '../env.ts';
import { langOf } from '../i18n.ts';
import { immich } from '../immich.ts';
// @ts-ignore lógica pura em JavaScript
import { buildBlocksFromAssets } from '../lib/albumImport.js';
import { getMeta, publicMeta } from '../meta.ts';

type Id = { Params: { id: string } };

export const storyOut = ({ password_hash, ...s }: Story) => ({
  ...s, has_password: !!password_hash, published: !!s.published, contributions_enabled: !!s.contributions_enabled,
  theme: parseJson<object | null>(s.theme, null), immich_album_ids: parseJson<string[]>(s.immich_album_ids, []),
});
const reload = (id: string) => storyOut(one<Story>('SELECT * FROM stories WHERE id = ?', id)!);
const pendingAssets = (id: string) => [...new Set(all<{ new_asset_ids: string }>(
  'SELECT new_asset_ids FROM sync_notifications WHERE story_id = ? AND dismissed = 0 ORDER BY created_at', id,
).flatMap((n) => parseJson<string[]>(n.new_asset_ids, [])))];

export default async function (app: FastifyInstance) {
  app.get('/stories', async (req) => {
    const u = requireUser(req);
    return all<Story & { cover: string | null; photos: number }>(`
      SELECT s.*,
        COALESCE(s.cover_asset_id,
          (SELECT json_extract(b.content, '$.asset_id') FROM blocks b WHERE b.story_id = s.id AND b.type = 'hero'
             AND json_extract(b.content, '$.asset_id') != '' ORDER BY b.position LIMIT 1),
          (SELECT json_extract(b.content, '$.asset_ids[0]') FROM blocks b WHERE b.story_id = s.id AND b.type = 'grid' ORDER BY b.position LIMIT 1)) AS cover,
        (SELECT COUNT(*) FROM sync_notifications n WHERE n.story_id = s.id AND n.dismissed = 0) AS pending_sync,
        (SELECT COUNT(*) FROM contributions c WHERE c.story_id = s.id AND c.status = 'pending') AS pending_contributions
      FROM stories s ${u.role === 'admin' ? '' : 'WHERE s.created_by = ?'} ORDER BY s.updated_at DESC`,
    ...(u.role === 'admin' ? [] : [u.id])).map(storyOut);
  });

  app.post<{ Body: { title?: string } }>('/stories', async (req, reply) => {
    const u = requireUser(req), title = String(req.body?.title || '').trim();
    if (!title) return fail(400, 'Give the story a title');
    const id = randomUUID();
    let slug = slugify(title);
    try { checkStorySlug(slug); } catch { slug = `story-${slug || id.slice(0, 6)}`; }
    if (one('SELECT 1 FROM stories WHERE slug = ?', slug)) slug = `${slug}-${id.slice(0, 5)}`;
    run('INSERT INTO stories (id, slug, title, created_by, theme) VALUES (?, ?, ?, ?, ?)', id, slug, title, u.id, JSON.stringify({ id: 'ecra', palette: 'auto' }));
    return reply.code(201).send(reload(id));
  });

  app.get<Id>('/stories/:id', async (req) => {
    const s = ownStory(req, req.params.id), blocks = readBlocks(s.id), fresh = pendingAssets(s.id);
    return {
      story: storyOut(s), blocks, new_assets: fresh,
      meta: publicMeta(await getMeta([...blockAssets(blocks), ...blocks.flatMap((b) => (b.type === 'map' && Array.isArray(b.content.asset_ids) ? b.content.asset_ids : [])), ...fresh], 2500)),
      pending_contributions: one<{ n: number }>("SELECT COUNT(*) AS n FROM contributions WHERE story_id = ? AND status = 'pending'", s.id)!.n,
    };
  });

  app.put<Id & { Body: Record<string, any> }>('/stories/:id', async (req) => {
    const s = ownStory(req, req.params.id), b = req.body || {};
    const set: Record<string, unknown> = {};
    if (b.title !== undefined) set.title = String(b.title).trim() || fail(400, 'The title is required');
    if (b.description !== undefined) set.description = String(b.description || '').trim() || null;
    if (b.cover_asset_id !== undefined) set.cover_asset_id = b.cover_asset_id || null;
    if (b.slug !== undefined && b.slug !== s.slug) {
      set.slug = checkStorySlug(b.slug);
      if (one('SELECT 1 FROM stories WHERE slug = ? AND id != ?', b.slug, s.id)) fail(409, 'That link is already in use');
    }
    if (b.sync_mode !== undefined) set.sync_mode = ['notify', 'auto', 'manual'].includes(b.sync_mode) ? b.sync_mode : fail(400, 'Invalid sync mode');
    if (b.theme !== undefined) set.theme = b.theme ? JSON.stringify(b.theme) : null;
    if (b.contributions_enabled !== undefined) {
      if (b.contributions_enabled && !s.password_hash) fail(400, 'Set a password before accepting contributions');
      set.contributions_enabled = b.contributions_enabled ? 1 : 0;
    }
    const keys = Object.keys(set);
    if (keys.length) {
      run(`UPDATE stories SET ${keys.map((k) => `${k} = @${k}`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = @id`, { ...set, id: s.id });
    }
    return reload(s.id);
  });

  app.delete<Id>('/stories/:id', async (req) => { run('DELETE FROM stories WHERE id = ?', ownStory(req, req.params.id).id); return { ok: true }; });

  app.post<Id & { Body: { published?: boolean } }>('/stories/:id/publish', async (req) => {
    const s = ownStory(req, req.params.id);
    run('UPDATE stories SET published = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', (req.body?.published ?? !s.published) ? 1 : 0, s.id);
    return reload(s.id);
  });

  app.post<Id & { Body: { password?: string | null } }>('/stories/:id/password', async (req) => {
    const s = ownStory(req, req.params.id), hash = req.body?.password ? await bcrypt.hash(String(req.body.password), 10) : null;
    // Sem password não há contribuições.
    run('UPDATE stories SET password_hash = ?, contributions_enabled = CASE WHEN ? IS NULL THEN 0 ELSE contributions_enabled END, updated_at = CURRENT_TIMESTAMP WHERE id = ?', hash, hash, s.id);
    return reload(s.id);
  });

  // ── Blocos ──────────────────────────────────────────────────────
  app.put<Id & { Body: { rev: number | null; blocks: BlockIn[] } }>('/stories/:id/blocks', async (req) => {
    const s = ownStory(req, req.params.id);
    if (!Array.isArray(req.body?.blocks)) fail(400, 'Missing blocks');
    return { rev: saveBlocks(s.id, req.body.rev ?? null, req.body.blocks) };
  });

  app.post<Id & { Body: { album_ids?: string[] } }>('/stories/:id/import-album', async (req) => {
    const s = ownStory(req, req.params.id), ids = req.body?.album_ids;
    if (!Array.isArray(ids) || !ids.length) return fail(400, 'Choose at least one album');
    const perAlbum = await Promise.all(ids.map(async (id) => ({ id, assets: await immich.albumAssets(id) })));
    const unique = [...new Map(perAlbum.flatMap((a) => a.assets).map((a) => [a.id, a])).values()]
      .sort((a, b) => (a.fileCreatedAt || '').localeCompare(b.fileCreatedAt || ''));
    if (!unique.length) return fail(400, 'The chosen albums have no photos');
    const rev = appendBlocks(s.id, buildBlocksFromAssets(unique, { ...env.importCfg, lang: langOf(req) }));
    for (const a of perAlbum) remember(s.id, a.id, a.assets.map((x) => x.id));
    run('UPDATE stories SET immich_album_ids = ? WHERE id = ?', JSON.stringify([...new Set([...parseJson<string[]>(s.immich_album_ids, []), ...ids])]), s.id);
    const blocks = readBlocks(s.id);
    return { rev, blocks, meta: publicMeta(await getMeta(blockAssets(blocks), 4000)) };
  });

  app.post<{ Body: { ids?: string[] } }>('/meta', async (req) => {
    requireUser(req);
    return publicMeta(await getMeta((req.body?.ids || []).slice(0, 2000), 5000));
  });

  app.post<Id>('/stories/:id/sync/dismiss', async (req) => {
    run('UPDATE sync_notifications SET dismissed = 1 WHERE story_id = ?', ownStory(req, req.params.id).id);
    return { ok: true };
  });
}
