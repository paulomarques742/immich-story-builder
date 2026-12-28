import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { canEdit, fail, ownGroup, ownStory, requireAdmin, requireUser } from '../access.ts';
import { slugify, validSlug } from '../content.ts';
import { all, db, one, run, type Group, type Story, type User } from '../db.ts';

type Id = { Params: { id: string } };
const groupOut = ({ password_hash, ...g }: Group) => ({
  ...g, has_password: !!password_hash,
  story_ids: all<{ story_id: string }>('SELECT story_id FROM share_group_stories WHERE group_id = ? ORDER BY added_at DESC', g.id).map((r) => r.story_id),
});
const reload = (id: string) => groupOut(one<Group>('SELECT * FROM share_groups WHERE id = ?', id)!);
const scope = (u: User) => (u.role === 'admin' ? { sql: '1 = 1', p: [] } : { sql: 's.created_by = ?', p: [u.id] });
const uniqueIds = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(String))] : fail(400, 'Lista em falta'));

// Grupos de partilha, comentários, actividade e notificações
export default async function (app: FastifyInstance) {
  app.get('/groups', async (req) => {
    const u = requireUser(req);
    return all<Group>(`SELECT * FROM share_groups ${u.role === 'admin' ? '' : 'WHERE created_by = ?'} ORDER BY name COLLATE NOCASE`, ...(u.role === 'admin' ? [] : [u.id])).map(groupOut);
  });
  app.post<{ Body: { name?: string } }>('/groups', async (req, reply) => {
    const u = requireUser(req), name = String(req.body?.name || '').trim(), slug = slugify(name);
    if (!validSlug(slug)) return fail(400, 'Escolhe um nome com pelo menos duas letras');
    if (one('SELECT 1 FROM share_groups WHERE slug = ?', slug)) return fail(409, 'Já existe um grupo com esse link');
    const id = randomUUID();
    run('INSERT INTO share_groups (id, slug, name, created_by) VALUES (?, ?, ?, ?)', id, slug, name, u.id);
    return reply.code(201).send(reload(id));
  });
  app.put<Id & { Body: { name?: string; description?: string; slug?: string } }>('/groups/:id', async (req) => {
    const g = ownGroup(req, req.params.id), b = req.body || {}, slug = b.slug ?? g.slug;
    if (!validSlug(slug)) fail(400, 'Link inválido');
    if (one('SELECT 1 FROM share_groups WHERE slug = ? AND id != ?', slug, g.id)) fail(409, 'Esse link já está em uso');
    run('UPDATE share_groups SET name = ?, description = ?, slug = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      b.name?.trim() || g.name, b.description !== undefined ? b.description.trim() || null : g.description, slug, g.id);
    return reload(g.id);
  });
  app.delete<Id>('/groups/:id', async (req) => { run('DELETE FROM share_groups WHERE id = ?', ownGroup(req, req.params.id).id); return { ok: true }; });
  app.post<Id & { Body: { password?: string | null } }>('/groups/:id/password', async (req) => {
    const g = ownGroup(req, req.params.id);
    run('UPDATE share_groups SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', req.body?.password ? await bcrypt.hash(String(req.body.password), 10) : null, g.id);
    return reload(g.id);
  });

  const link = db.prepare('INSERT OR IGNORE INTO share_group_stories (group_id, story_id) VALUES (?, ?)');
  const unlink = db.prepare('DELETE FROM share_group_stories WHERE group_id = ? AND story_id = ?');
  app.put<Id & { Body: { story_ids?: string[] } }>('/groups/:id/stories', async (req) => {
    const u = requireUser(req), g = ownGroup(req, req.params.id), ids = uniqueIds(req.body?.story_ids);
    const had = groupOut(g).story_ids;
    // As que já lá estavam podem ser de outra pessoa; só as novas têm de ser minhas.
    for (const id of ids) if (!had.includes(id) && !canEdit(u, one<Story>('SELECT * FROM stories WHERE id = ?', id) ?? fail(400, 'Story não encontrada'))) fail(403, 'Sem permissão');
    db.transaction(() => {
      for (const id of had) if (!ids.includes(id)) unlink.run(g.id, id);
      for (const id of ids) link.run(g.id, id);
    })();
    return reload(g.id);
  });
  app.get<Id>('/stories/:id/groups', async (req) =>
    all<{ group_id: string }>('SELECT group_id FROM share_group_stories WHERE story_id = ?', ownStory(req, req.params.id).id).map((r) => r.group_id));
  app.put<Id & { Body: { group_ids?: string[] } }>('/stories/:id/groups', async (req) => {
    const u = requireUser(req), s = ownStory(req, req.params.id), ids = uniqueIds(req.body?.group_ids);
    const mine = all<Group>('SELECT * FROM share_groups').filter((g) => canEdit(u, g)).map((g) => g.id);
    db.transaction(() => { for (const g of mine) (ids.includes(g) ? link : unlink).run(g, s.id); })();
    return { ok: true };
  });

  // ── Comentários ─────────────────────────────────────────────────
  app.delete<Id>('/comments/:id', async (req) => {
    const c = one<{ id: string; story_id: string }>('SELECT * FROM comments WHERE id = ?', req.params.id) ?? fail(404, 'Comentário não encontrado');
    ownStory(req, c.story_id);
    run('DELETE FROM comments WHERE id = ?', c.id);
    return { ok: true };
  });
  app.get<{ Querystring: { story_id?: string } }>('/admin/comments', async (req) => {
    requireAdmin(req);
    return all(`SELECT c.*, s.title AS story_title, s.slug AS story_slug FROM comments c JOIN stories s ON s.id = c.story_id
      WHERE c.story_id = COALESCE(?, c.story_id) ORDER BY c.created_at DESC`, req.query.story_id || null);
  });

  // ── Actividade ──────────────────────────────────────────────────
  app.get<{ Querystring: { story?: string } }>('/social/feed', async (req) => {
    const { sql, p } = scope(requireUser(req)), only = req.query.story;
    return all(`SELECT c.id, c.author_name, c.body, c.asset_id, c.created_at, s.id AS story_id, s.title AS story_title, s.slug AS story_slug
      FROM comments c JOIN stories s ON s.id = c.story_id WHERE ${sql} ${only ? 'AND s.id = ?' : ''} ORDER BY c.created_at DESC LIMIT 200`, ...p, ...(only ? [only] : []));
  });
  app.get('/social/assets', async (req) => {
    const { sql, p } = scope(requireUser(req));
    return all(`
      SELECT s.id AS story_id, s.title AS story_title, s.slug AS story_slug, e.asset_id, SUM(e.l) AS likes, SUM(e.c) AS comments
      FROM (SELECT story_id, asset_id, 1 AS l, 0 AS c FROM likes UNION ALL SELECT story_id, asset_id, 0, 1 FROM comments WHERE asset_id != '__story__') e
      JOIN stories s ON s.id = e.story_id WHERE ${sql}
      GROUP BY s.id, e.asset_id ORDER BY s.title COLLATE NOCASE, SUM(e.l) + SUM(e.c) DESC`, ...p);
  });
  app.get('/social/ranking', async (req) => {
    const { sql, p } = scope(requireUser(req));
    return all(`SELECT s.id AS story_id, s.title AS story_title, s.slug AS story_slug, l.asset_id, COUNT(*) AS likes FROM likes l JOIN stories s ON s.id = l.story_id
      WHERE ${sql} GROUP BY s.id, l.asset_id ORDER BY likes DESC LIMIT 30`, ...p);
  });

  app.get('/notifications', async (req) => all<{ payload: string }>('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', requireUser(req).id)
    .map((n) => ({ ...n, payload: JSON.parse(n.payload) })));
  app.post('/notifications/read-all', async (req) => { run('UPDATE notifications SET read = 1 WHERE user_id = ?', requireUser(req).id); return { ok: true }; });
}
