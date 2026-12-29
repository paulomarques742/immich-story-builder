import { randomUUID } from 'node:crypto';
import { blockAssets, fail } from './access.ts';
import { all, db, one, parseJson, run, type Block } from './db.ts';
import { getMeta } from './meta.ts';

export const BLOCK_TYPES = ['hero', 'grid', 'text', 'map', 'video', 'divider', 'quote', 'spacer'];
export type BlockIn = { id?: string; type: string; content: Record<string, unknown> };

export const readBlocks = (storyId: string) =>
  all<Block>('SELECT id, type, content FROM blocks WHERE story_id = ? ORDER BY position ASC, created_at ASC', storyId)
    .map((b) => ({ id: b.id, type: b.type, content: parseJson<Record<string, any>>(b.content, {}) }));

export const slugify = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
const RESERVED = new Set(['api', 'login', 'dashboard', 'editor', 'social', 'g', 'assets', 'manifest', 'healthz']);
export const validSlug = (s: unknown): s is string => typeof s === 'string' && s.length >= 2 && s.length <= 100 && /^[a-z0-9][a-z0-9-]*$/.test(s);
export function checkStorySlug(s: unknown): string {
  if (!validSlug(s) || RESERVED.has(s)) return fail(400, 'Invalid or reserved link');
  return s;
}

export const bumpRev = (storyId: string) =>
  one<{ rev: number }>('UPDATE stories SET rev = rev + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ? RETURNING rev', storyId)!.rev;

const rememberStmt = db.prepare('INSERT OR IGNORE INTO story_assets (story_id, asset_id, album_id) VALUES (?, ?, ?)');
/** Marca fotos de um álbum como já vistas por esta story, para o sync só avisar das que chegarem depois. */
export const remember = db.transaction((storyId: string, albumId: string, ids: string[]) => {
  for (const id of ids) rememberStmt.run(storyId, id, albumId);
});

const insert = db.prepare('INSERT INTO blocks (id, story_id, type, position, content) VALUES (?, ?, ?, ?, ?)');

/** Substitui os blocos da story. `rev` é a revisão em que a edição se baseou; se já mudou, recusa. */
export const saveBlocks = db.transaction((storyId: string, rev: number | null, blocks: BlockIn[]) => {
  const cur = one<{ rev: number }>('SELECT rev FROM stories WHERE id = ?', storyId)!;
  if (rev !== null && cur.rev !== rev) fail(409, 'The story was changed in another window');
  const have = new Map(all<Block>('SELECT * FROM blocks WHERE story_id = ?', storyId).map((b) => [b.id, b]));
  const seen = new Set<string>();
  blocks.forEach((b, position) => {
    if (!BLOCK_TYPES.includes(b?.type) || typeof b.content !== 'object' || !b.content) fail(400, 'Invalid block');
    const id = b.id && !seen.has(b.id) ? b.id : randomUUID();
    seen.add(id);
    const content = JSON.stringify(b.content), old = have.get(id);
    if (!old) insert.run(one('SELECT 1 FROM blocks WHERE id = ?', id) ? randomUUID() : id, storyId, b.type, position, content);
    else if (old.content !== content || old.position !== position || old.type !== b.type) {
      run('UPDATE blocks SET type = ?, content = ?, position = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', b.type, content, position, id);
    }
  });
  for (const id of have.keys()) if (!seen.has(id)) run('DELETE FROM blocks WHERE id = ?', id);
  getMeta(blockAssets(blocks)); // aquece os metadados em segundo plano
  return bumpRev(storyId);
});

export const appendBlocks = db.transaction((storyId: string, blocks: BlockIn[]) => {
  let pos = (one<{ m: number | null }>('SELECT MAX(position) AS m FROM blocks WHERE story_id = ?', storyId)?.m ?? -1) + 1;
  for (const b of blocks) insert.run(randomUUID(), storyId, b.type, pos++, JSON.stringify(b.content));
  getMeta(blockAssets(blocks));
  return bumpRev(storyId);
});

export const notify = (userId: string | null, type: string, payload: object) => {
  if (userId) run('INSERT INTO notifications (id, user_id, type, payload) VALUES (?, ?, ?, ?)', randomUUID(), userId, type, JSON.stringify(payload));
};
