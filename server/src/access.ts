import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { all, one, parseJson, type Group, type Story, type User } from './db.ts';
import { env } from './env.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
}
export const fail = (status: number, msg: string): never => { throw new HttpError(status, msg); };

const DAYS30 = 30 * 86_400;
// Quem instalou a story ou o grupo volta de meses a meses, por um aviso: não deve ter de repetir a password.
const DAYS180 = 180 * 86_400;
const cookieOpts = (req: FastifyRequest, maxAge = DAYS30) => ({ path: '/', httpOnly: true, sameSite: 'lax' as const, secure: req.protocol === 'https', maxAge });
const verify = <T>(token: string | undefined): T | null => {
  if (!token) return null;
  try { return jwt.verify(token, env.jwtSecret) as T; } catch { return null; }
};

// ── Sessão de quem cria ───────────────────────────────────────────
// Cookie httpOnly: o token deixa de andar no localStorage e nos URLs das imagens.

export function startSession(req: FastifyRequest, reply: FastifyReply, userId: string) {
  reply.setCookie('mv_session', jwt.sign({ sub: userId }, env.jwtSecret, { expiresIn: DAYS30 }), cookieOpts(req));
}
export const endSession = (reply: FastifyReply) => reply.clearCookie('mv_session', { path: '/' });

export function currentUser(req: FastifyRequest): User | null {
  const p = verify<{ sub?: string }>(req.cookies.mv_session);
  const user = p?.sub ? one<User>('SELECT * FROM users WHERE id = ?', p.sub) : undefined;
  return user?.approved ? user : null;
}
export const requireUser = (req: FastifyRequest): User => currentUser(req) ?? fail(401, 'Sessão expirada');
export function requireAdmin(req: FastifyRequest): User {
  const u = requireUser(req);
  return u.role === 'admin' ? u : fail(403, 'Só para administradores');
}
export const safeUser = ({ id, email, name, role, created_at }: User) => ({ id, email, name, role, created_at });

export const canEdit = (u: User | null, row: { created_by: string | null }) => !!u && (u.role === 'admin' || row.created_by === u.id);

export function ownStory(req: FastifyRequest, id: string): Story {
  const u = requireUser(req);
  const s = one<Story>('SELECT * FROM stories WHERE id = ?', id) ?? fail(404, 'Story não encontrada');
  return canEdit(u, s) ? s : fail(403, 'Sem permissão');
}
export function ownGroup(req: FastifyRequest, id: string): Group {
  const u = requireUser(req);
  const g = one<Group>('SELECT * FROM share_groups WHERE id = ?', id) ?? fail(404, 'Grupo não encontrado');
  return canEdit(u, g) ? g : fail(403, 'Sem permissão');
}

// ── Acesso de quem vê ─────────────────────────────────────────────
// Um só cookie assinado com as stories e os grupos já desbloqueados. Cada entrada guarda uma impressão da
// password em vigor: mudar a password volta a fechar o acesso a toda a gente.

type Grants = { s: Record<string, string>; g: Record<string, string>; iat?: number };
export const stamp = (hash: string | null) => (hash ? createHash('sha256').update(hash).digest('base64url').slice(0, 10) : 'open');

function grants(req: FastifyRequest): Grants {
  const p = verify<Partial<Grants>>(req.cookies.mv_access);
  return { s: p?.s ?? {}, g: p?.g ?? {}, iat: p?.iat };
}
export function grant(req: FastifyRequest, reply: FastifyReply, kind: 's' | 'g', row: { id: string; password_hash: string | null }) {
  const { iat = 0, ...g } = grants(req);
  if (g[kind][row.id] === stamp(row.password_hash) && Date.now() / 1000 - iat < 86_400) return; // renova-se uma vez por dia
  // Limite do tamanho do cookie: ficam os 25 acessos mais recentes de cada tipo.
  delete g[kind][row.id];
  g[kind] = Object.fromEntries([...Object.entries(g[kind]).slice(-24), [row.id, stamp(row.password_hash)]]);
  reply.setCookie('mv_access', jwt.sign(g, env.jwtSecret, { expiresIn: DAYS180 }), cookieOpts(req, DAYS180));
}

export const groupUnlocked = (req: FastifyRequest, g: Group) => !g.password_hash || grants(req).g[g.id] === stamp(g.password_hash);

export const findGroup = (slug: string) => one<Group>('SELECT * FROM share_groups WHERE slug = ?', slug) ?? fail(404, 'Grupo não encontrado');
export const groupOpen = (req: FastifyRequest, g: Group) => groupUnlocked(req, g) || canEdit(currentUser(req), g);
export function openGroup(req: FastifyRequest, slug: string): Group {
  const g = findGroup(slug);
  return groupOpen(req, g) ? g : fail(403, 'Grupo protegido por password');
}

export function storyUnlocked(req: FastifyRequest, s: Story): boolean {
  if (!s.password_hash) return true;
  const g = grants(req);
  if (g.s[s.id] === stamp(s.password_hash)) return true;
  if (canEdit(currentUser(req), s)) return true;
  // Quem entrou na página de um grupo abre as stories desse grupo sem outra password.
  const visited = Object.keys(g.g);
  return visited.length > 0 && all<Group>(
    'SELECT gr.* FROM share_groups gr JOIN share_group_stories gs ON gs.group_id = gr.id WHERE gs.story_id = ? AND gr.id IN (SELECT value FROM json_each(?))',
    s.id, JSON.stringify(visited),
  ).some((gr) => g.g[gr.id] === stamp(gr.password_hash));
}

export function publicStory(req: FastifyRequest, slug: string): Story {
  const s = one<Story>('SELECT * FROM stories WHERE slug = ?', slug);
  // Rascunhos só são visíveis (pré-visualização) para quem os pode editar.
  if (!s || (!s.published && !canEdit(currentUser(req), s))) return fail(404, 'Story não encontrada');
  return s;
}
/** Todo o conteúdo de uma story (fotos, comentários, pessoas…) passa por aqui, não só os blocos. */
export function openStory(req: FastifyRequest, slug: string): Story {
  const s = publicStory(req, slug);
  return storyUnlocked(req, s) ? s : fail(403, 'Story protegida por password');
}

export function blockAssets(blocks: { type: string; content: unknown }[]): string[] {
  const ids = new Set<string>();
  for (const b of blocks) {
    const c = parseJson<any>(b.content, {});
    if (typeof c.asset_id === 'string' && c.asset_id) ids.add(c.asset_id);
    // Num mapa, asset_ids servem só para ler a localização: não são mostradas nem servidas.
    if (b.type !== 'map' && Array.isArray(c.asset_ids)) for (const id of c.asset_ids) if (typeof id === 'string') ids.add(id);
  }
  return [...ids];
}

// Assets de cada story em memória, por revisão, para não reler os blocos em cada miniatura.
const assetCache = new Map<string, { key: string; ids: Set<string> }>();
export function storyAssets(s: Story): Set<string> {
  const key = `${s.rev}/${s.cover_asset_id}`, hit = assetCache.get(s.id);
  if (hit?.key === key) return hit.ids;
  const ids = new Set(blockAssets(all('SELECT type, content FROM blocks WHERE story_id = ?', s.id)));
  if (s.cover_asset_id) ids.add(s.cover_asset_id);
  if (assetCache.size > 200) assetCache.clear();
  assetCache.set(s.id, { key, ids });
  return ids;
}
