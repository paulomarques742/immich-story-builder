import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createMock, ids } from './mock-immich.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memoire-sync-')), mock = createMock();
await new Promise<void>((r) => mock.server.listen(0, r));
Object.assign(process.env, { DATABASE_PATH: path.join(dir, 'db.sqlite'), JWT_SECRET: 'x'.repeat(40), IMMICH_URL: `http://127.0.0.1:${(mock.server.address() as AddressInfo).port}`, IMMICH_API_KEY: 'mock-key' });
const { db, all, run } = await import('../src/db.ts');
const { syncOnce } = await import('../src/sync.ts');
const { getMeta } = await import('../src/meta.ts');
const { blockAssets } = await import('../src/access.ts');
after(async () => {
  await getMeta(blockAssets(all('SELECT type, content FROM blocks')), 5000);
  mock.server.closeAllConnections(); mock.server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('sync: a primeira passagem é ponto de partida; depois só entra o que é novo', async () => {
  const albums = JSON.stringify([ids.album(1)]);
  run("INSERT INTO stories (id, slug, title, immich_album_ids, sync_mode) VALUES ('n', 'n', 'Avisar', ?, 'notify'), ('a', 'a', 'Auto', ?, 'auto'), ('m', 'm', 'Manual', ?, 'manual')", albums, albums, albums);
  await syncOnce();
  assert.equal(all('SELECT * FROM sync_notifications').length, 0);
  assert.equal(all('SELECT * FROM blocks').length, 0, 'modo auto não pode duplicar o álbum inteiro');

  mock.calls.length = 0;
  await syncOnce();
  assert.ok(!mock.calls.includes('POST /search/metadata'), 'álbum sem alterações não é relido');

  mock.albums[0]!.assets.push(mock.make(30), mock.make(31), mock.make(32, 'VIDEO'));
  mock.albums[0]!.updatedAt = '2026-08-21T00:00:00Z';
  await syncOnce(); await syncOnce();
  const n = all<{ story_id: string; new_asset_ids: string }>('SELECT * FROM sync_notifications');
  assert.equal(n.length, 1); assert.equal(n[0]!.story_id, 'n');
  assert.deepEqual(JSON.parse(n[0]!.new_asset_ids), [30, 31, 32].map(ids.asset));
  const b = all<{ story_id: string; type: string }>('SELECT * FROM blocks ORDER BY position');
  assert.deepEqual(b.map((x) => [x.story_id, x.type]), [['a', 'grid'], ['a', 'video']]);
});
