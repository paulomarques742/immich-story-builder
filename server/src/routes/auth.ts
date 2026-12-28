import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { currentUser, endSession, fail, requireAdmin, safeUser, startSession } from '../access.ts';
import { all, db, one, run, type User } from '../db.ts';
import { env } from '../env.ts';

const NOBODY = bcrypt.hashSync(randomUUID(), 10);
const slow = { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } };

export default async function (app: FastifyInstance) {
  app.post<{ Body: { email?: string; password?: string } }>('/auth/login', slow, async (req, reply) => {
    const email = String(req.body?.email || '').trim(), password = String(req.body?.password || '');
    const user = one<User>('SELECT * FROM users WHERE email = ? COLLATE NOCASE', email);
    // Compara sempre, exista ou não a conta, para o tempo de resposta não a denunciar.
    const ok = await bcrypt.compare(password, user?.password_hash || NOBODY);
    if (!user || !ok) return fail(401, 'Email ou password errados');
    if (!user.approved) return fail(403, 'A tua conta ainda espera aprovação do administrador');
    startSession(req, reply, user.id);
    return { user: safeUser(user) };
  });

  app.post<{ Body: { email?: string; password?: string; name?: string } }>('/auth/register', slow, async (req, reply) => {
    const email = String(req.body?.email || '').trim().toLowerCase(), name = String(req.body?.name || '').trim(), password = String(req.body?.password || '');
    if (!/^\S+@\S+$/.test(email) || !name) return fail(400, 'Preenche o nome e um email válido');
    if (password.length < 8) return fail(400, 'A password precisa de pelo menos 8 caracteres');
    if (one('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE', email)) return fail(409, 'Já existe uma conta com esse email');
    const admin = !!env.adminEmail && email === env.adminEmail;
    const id = randomUUID();
    run('INSERT INTO users (id, email, name, password_hash, role, approved) VALUES (?, ?, ?, ?, ?, ?)',
      id, email, name, await bcrypt.hash(password, 10), admin ? 'admin' : 'editor', admin ? 1 : 0);
    if (!admin) return reply.code(202).send({ pending: true });
    startSession(req, reply, id);
    return { user: safeUser(one<User>('SELECT * FROM users WHERE id = ?', id)!) };
  });

  app.post('/auth/logout', async (_req, reply) => { endSession(reply); return { ok: true }; });
  app.get('/auth/me', async (req) => {
    const u = currentUser(req);
    return { user: u && safeUser(u) };
  });

  app.get('/admin/users', async (req) => {
    requireAdmin(req);
    return all('SELECT id, email, name, role, approved, created_at FROM users ORDER BY approved ASC, created_at DESC');
  });
  app.post<{ Params: { id: string } }>('/admin/users/:id/approve', async (req) => {
    requireAdmin(req);
    if (!run('UPDATE users SET approved = 1 WHERE id = ?', req.params.id).changes) fail(404, 'Utilizador não encontrado');
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>('/admin/users/:id', async (req) => {
    const me = requireAdmin(req);
    if (req.params.id === me.id) fail(400, 'Não podes eliminar a tua própria conta');
    // As stories e os grupos passam para o administrador, para os links partilhados continuarem a funcionar.
    db.transaction(() => {
      run('UPDATE stories SET created_by = ? WHERE created_by = ?', me.id, req.params.id);
      run('UPDATE share_groups SET created_by = ? WHERE created_by = ?', me.id, req.params.id);
      run('DELETE FROM users WHERE id = ?', req.params.id);
    })();
    return { ok: true };
  });
}
