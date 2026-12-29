import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { env } from './env.ts';

const SCHEMA_VERSION = 2;

fs.mkdirSync(env.dataDir, { recursive: true });
const existed = fs.existsSync(env.dbPath);
export const db: Database.Database = new Database(env.dbPath);
db.pragma('busy_timeout = 5000');

// user_version só existe a partir da v2: 0 = base de dados da versão antiga (ou nova, vazia).
const from = db.pragma('user_version', { simple: true }) as number;
if (existed && from < SCHEMA_VERSION && db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'stories'").get()) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(env.dataDir, `backup-v${from || 1}-${stamp}.sqlite`);
  db.prepare('VACUUM INTO ?').run(backup); // cópia consistente, WAL incluído
  console.log(`[db] Backup before migrating: ${backup}`);
}

db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('foreign_keys = ON');

const columns = (table: string) =>
  new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));

function addColumns(table: string, defs: Record<string, string>) {
  const have = columns(table);
  for (const [name, def] of Object.entries(defs)) {
    if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
  }
}

db.transaction(() => {
  db.exec(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  // Migrações da versão 1
  addColumns('stories', { theme: 'TEXT DEFAULT NULL', contributions_enabled: 'INTEGER NOT NULL DEFAULT 0' });
  addColumns('users', { approved: 'INTEGER DEFAULT 1' });
  // v2: revisão da story (gravação automática sem perder alterações de outra janela)
  addColumns('stories', { rev: 'INTEGER NOT NULL DEFAULT 0' });
  addColumns('push_subs', { lang: 'TEXT' });
  db.pragma(`user_version = ${SCHEMA_VERSION}`);
})();

export type User = { id: string; email: string; name: string; password_hash: string | null; role: string; approved: number; created_at: string };
export type Story = {
  id: string; slug: string; title: string; description: string | null; cover_asset_id: string | null;
  password_hash: string | null; immich_album_ids: string; sync_mode: string; published: number;
  created_by: string | null; created_at: string; updated_at: string; theme: string | null;
  contributions_enabled: number; rev: number;
};
export type Block = { id: string; story_id: string; type: string; position: number; content: string };
export type Group = { id: string; slug: string; name: string; description: string | null; password_hash: string | null; created_by: string | null };

export const one = <T>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T | undefined;
export const all = <T>(sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as T[];
export const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...p);
export const parseJson = <T>(s: unknown, fallback: T): T => {
  if (typeof s !== 'string') return (s as T) ?? fallback;
  try { return JSON.parse(s) ?? fallback; } catch { return fallback; }
};
