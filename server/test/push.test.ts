import assert from 'node:assert/strict';
import { createECDH, randomBytes, type ECDH } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
// @ts-ignore sem tipos
import ece from 'http_ece';
import { createMock, ids } from './mock-immich.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memoire-push-')), mock = createMock(), A = ids.asset;
await new Promise<void>((r) => mock.server.listen(0, r));
// Serviço de push simulado: decifra o que chega, como faria o browser.
const devices = new Map<string, { ecdh: ECDH; auth: Buffer }>(), got: { to: string; msg: any }[] = [], answers: number[] = [];
const service = http.createServer(async (req, res) => {
  const parts: Buffer[] = []; for await (const c of req) parts.push(c as Buffer);
  const code = answers.shift() ?? 201, d = devices.get(req.url!)!;
  if (code === 201) {
    assert.match(req.headers.authorization!, /^vapid t=.+, k=.+/); assert.equal(req.headers['content-encoding'], 'aes128gcm');
    got.push({ to: req.url!, msg: JSON.parse(ece.decrypt(Buffer.concat(parts), { version: 'aes128gcm', privateKey: d.ecdh, authSecret: d.auth }).toString()) });
  }
  res.writeHead(code); res.end();
});
await new Promise<void>((r) => service.listen(0, r));
const origin = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
Object.assign(process.env, { DATABASE_PATH: path.join(dir, 'db.sqlite'), JWT_SECRET: 'x'.repeat(40), IMMICH_URL: `http://127.0.0.1:${(mock.server.address() as AddressInfo).port}`, IMMICH_API_KEY: 'mock-key', PUSH_TEST_ORIGIN: origin, PUSH_RETRY_MS: '5', PUBLIC_URL: 'https://memoire.example' });
const { db, run, one } = await import('../src/db.ts');
const { getMeta } = await import('../src/meta.ts');
const { appendBlocks } = await import('../src/content.ts');
const { pushOnce, subscribe } = await import('../src/push.ts');
after(async () => {
  await getMeta(Array.from({ length: 24 }, (_, i) => A(i)), 5000);
  for (const s of [mock.server, service]) { s.closeAllConnections(); s.close(); } db.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const calm = () => { run("UPDATE stories SET updated_at = datetime('now', '-1 hour')"); run("UPDATE share_group_stories SET added_at = datetime('now', '-1 hour')"); };
const add = (s: string, ...n: number[]) => appendBlocks(s, [{ type: 'grid', content: { asset_ids: n.map(A) } }]);
const device = (kind: 's' | 'g', id: string, name: string, lang: 'en' | 'pt' | null = null) => {
  const ecdh = createECDH('prime256v1'), auth = randomBytes(16); ecdh.generateKeys(); devices.set(`/${name}`, { ecdh, auth });
  const row = one<any>(`SELECT * FROM ${kind === 's' ? 'stories' : 'share_groups'} WHERE id = ?`, id)!;
  subscribe(kind, row, { endpoint: `${origin}/${name}`, keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') } }, lang);
};
const told = () => got.splice(0).map((g) => [g.to, g.msg.title, g.msg.body, g.msg.url]).sort();

beforeEach(async () => {
  for (const t of ['push_subs', 'push_state', 'share_group_stories', 'share_groups', 'blocks', 'stories']) run(`DELETE FROM ${t}`);
  got.length = 0; answers.length = 0;
  for (const s of ['a', 'b']) { run('INSERT INTO stories (id, slug, title, published) VALUES (?, ?, ?, 1)', s, `story-${s}`, `Story ${s.toUpperCase()}`); add(s, 0, 1); }
  run("INSERT INTO share_groups (id, slug, name) VALUES ('g', 'turma', 'Turma')");
  run("INSERT INTO share_group_stories (group_id, story_id) VALUES ('g', 'a')");
  calm(); device('s', 'a', 'ana'); device('g', 'g', 'rui', 'pt');
  await getMeta(Array.from({ length: 24 }, (_, i) => A(i)), 5000);
  await pushOnce();
  assert.deepEqual(told(), [], 'o que já lá estava não é novidade');
});

test('fotos novas: um aviso por sessão de edição, para a story e para o grupo, na língua de cada um', async () => {
  add('a', 2); await pushOnce(); add('a', 3, 13); await pushOnce();
  assert.deepEqual(told(), [], 'espera que a edição acalme');
  calm(); await pushOnce();
  assert.deepEqual(told(), [
    ['/ana', 'Story A', '3 new photos and videos', `/story-a?photo=${A(2)}`],
    ['/rui', 'Turma', '3 fotos e vídeos novos em Story A', `/g/turma/story-a?photo=${A(2)}`],
  ]);
  await pushOnce(); assert.deepEqual(told(), [], 'não repete');
  run("DELETE FROM blocks WHERE story_id = 'a' AND position > 0"); run("UPDATE stories SET rev = rev + 1 WHERE id = 'a'"); await pushOnce();
  add('a', 2); calm(); await pushOnce();
  assert.deepEqual(told(), [], 'tirar e voltar a pôr a mesma foto não é novidade');
});

test('story nova no grupo: avisa o grupo uma vez, e junta tudo num só aviso', async () => {
  run("INSERT INTO share_group_stories (group_id, story_id) VALUES ('g', 'b')"); await pushOnce();
  assert.deepEqual(told(), [], 'dá tempo para desfazer');
  add('a', 4); add('b', 5); calm(); await pushOnce();
  assert.deepEqual(told(), [
    ['/ana', 'Story A', '1 new photo', `/story-a?photo=${A(4)}`],
    ['/rui', 'Turma', 'Nova story: Story B\n1 foto nova em Story A', '/g/turma'],
  ]);
});

test('rascunhos não avisam', async () => {
  run("UPDATE stories SET published = 0 WHERE id = 'a'"); add('a', 6); calm(); await pushOnce();
  assert.deepEqual(told(), []);
});

test('password mudada: só volta a receber quem entra com a nova', async () => {
  run("UPDATE stories SET password_hash = 'outra' WHERE id = 'a'"); add('a', 7); calm(); await pushOnce();
  assert.deepEqual(told().map((x) => x[0]), ['/rui']);
  device('s', 'a', 'ana'); add('a', 8); calm(); await pushOnce();
  assert.deepEqual(told().map((x) => x[0]), ['/ana', '/rui']);
});

test('falhas: repete as passageiras e esquece quem desinstalou', async () => {
  run("DELETE FROM push_subs WHERE kind = 'g'");
  answers.push(503); add('a', 9); calm(); await pushOnce();
  assert.equal(told().length, 1);
  answers.push(410); add('a', 10); calm(); await pushOnce();
  assert.equal(told().length, 0); assert.equal(one<any>('SELECT COUNT(*) n FROM push_subs').n, 0);
});
