import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createECDH, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import bcrypt from 'bcryptjs';
import Database from 'better-sqlite3';
import sharp from 'sharp';
import { createMock, ids } from './mock-immich.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memoire-test-')), dbPath = path.join(dir, 'db.sqlite');
const mock = createMock(), PORT = 34571, base = `http://127.0.0.1:${PORT}`;
let proc: ChildProcess, log = '';

/** Cliente com os seus próprios cookies, como um browser. */
class Client {
  jar = new Map<string, string>();
  async raw(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const bin = body instanceof Uint8Array;
    const res = await fetch(base + url, {
      method, redirect: 'manual', body: body === undefined ? undefined : bin ? body as BodyInit : JSON.stringify(body),
      headers: { ...(body === undefined ? {} : { 'content-type': bin ? 'application/octet-stream' : 'application/json' }), cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
    });
    for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0]!.split('='); this.jar.set(k!, v!); }
    return res;
  }
  async ok(method: string, url: string, body?: unknown, headers?: Record<string, string>): Promise<any> {
    const r = await this.raw(method, url, body, headers), t = await r.text();
    assert.ok(r.ok, `${method} ${url} → ${r.status} ${t.slice(0, 200)}`);
    return JSON.parse(t);
  }
  async status(method: string, url: string, body?: unknown, headers?: Record<string, string>) { const r = await this.raw(method, url, body, headers); await r.arrayBuffer(); return r.status; }
}
const owner = new Client();
const A = (n: number) => ids.asset(n);

before(async () => {
  // Base de dados tal como a versão 1 a deixa: esquema antigo, conteúdo real, sem as tabelas novas.
  const old = new Database(dbPath);
  old.pragma('journal_mode = WAL');
  old.exec(fs.readFileSync(new URL('./fixtures/schema-v1.sql', import.meta.url), 'utf8'));
  old.exec('ALTER TABLE stories ADD COLUMN theme TEXT; ALTER TABLE users ADD COLUMN approved INTEGER DEFAULT 1; ALTER TABLE stories ADD COLUMN contributions_enabled INTEGER NOT NULL DEFAULT 0; CREATE TABLE guests (id TEXT)');
  const pw = bcrypt.hashSync('segredo123', 4);
  old.prepare("INSERT INTO users (id, email, name, password_hash, role, approved) VALUES ('u1', 'Dona@x.pt', 'Dona', ?, 'admin', 1)").run(pw);
  const story = old.prepare('INSERT INTO stories (id, slug, title, published, password_hash, created_by, theme, immich_album_ids) VALUES (?, ?, ?, 1, ?, ?, ?, ?)');
  story.run('s1', 'islandia', 'Islândia', null, 'u1', '{"id":"nordic","accent":"#123456"}', '[]');
  story.run('s2', 'secreta', 'Secreta', bcrypt.hashSync('abre', 4), 'u1', null, JSON.stringify([ids.album(1)]));
  const block = old.prepare('INSERT INTO blocks (id, story_id, type, position, content) VALUES (?, ?, ?, ?, ?)');
  for (const s of ['s1', 's2']) {
    block.run(`${s}-a`, s, 'hero', 0, JSON.stringify({ asset_id: A(0), title: 'Capa' }));
    block.run(`${s}-b`, s, 'grid', 1, JSON.stringify({ asset_ids: [A(1), A(2)], columns: 2 }));
  }
  old.prepare("INSERT INTO comments (id, story_id, asset_id, author_name, body) VALUES ('c1', 's2', ?, 'Rosa', 'privado')").run(A(1));
  old.prepare("INSERT INTO likes (id, story_id, asset_id, fingerprint) VALUES ('l1', 's1', ?, 'fp-antigo')").run(A(1));
  old.prepare("INSERT INTO share_groups (id, slug, name, password_hash, created_by) VALUES ('g1', 'familia', 'Família', ?, 'u1')").run(bcrypt.hashSync('grupo', 4));
  old.prepare("INSERT INTO share_group_stories (group_id, story_id) VALUES ('g1', 's2')").run();
  old.close();

  await new Promise<void>((r) => mock.server.listen(0, r));
  fs.mkdirSync(path.join(dir, 'web'));
  fs.writeFileSync(path.join(dir, 'web', 'index.html'), '<html><head><title>Memoire</title><link rel="manifest" href="/manifest.webmanifest"></head></html>');
  proc = spawn(process.execPath, ['src/index.ts'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(PORT), DATABASE_PATH: dbPath, WEB_DIST: path.join(dir, 'web'), JWT_SECRET: 'x'.repeat(40), IMMICH_URL: `http://127.0.0.1:${(mock.server.address() as AddressInfo).port}`, IMMICH_API_KEY: 'mock-key', ADMIN_EMAIL: 'chefe@x.pt', CONTRIBUTION_MAX_SIZE_MB: '30' },
  });
  proc.stdout!.on('data', (d) => { log += d; }); proc.stderr!.on('data', (d) => { log += d; });
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/healthz`).then((r) => r.ok, () => false)) break;
    if (i > 100 || proc.exitCode !== null) throw new Error(`servidor não arrancou:\n${log}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  await owner.ok('POST', '/api/auth/login', { email: 'dona@x.pt', password: 'segredo123' });
});
after(async () => {
  const gone = new Promise((r) => proc.once('exit', r));
  if (proc.exitCode === null) { proc.kill(); await gone; } mock.server.closeAllConnections(); mock.server.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('migração: faz cópia de segurança e mantém dados, passwords e tabelas desconhecidas', async () => {
  const backup = fs.readdirSync(dir).find((f) => f.startsWith('backup-v1-'))!;
  assert.ok(backup, 'sem cópia de segurança');
  const b = new Database(path.join(dir, backup), { readonly: true });
  assert.equal((b.prepare('SELECT COUNT(*) n FROM stories').get() as any).n, 2); b.close();
  const d = new Database(dbPath, { readonly: true });
  assert.ok(d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'guests'").get()); d.close();
  const v = await new Client().ok('GET', '/api/public/islandia', undefined, { 'x-visitor': 'fp-antigo' });
  assert.equal(v.blocks[0].content.title, 'Capa');
  assert.deepEqual(v.story.theme, { id: 'nordic', accent: '#123456' });
  assert.deepEqual(v.liked, [A(1)]);
  assert.equal(v.meta[A(0)].w, 3000);
  assert.match(v.meta[A(0)].color, /^#[0-9a-f]{6}$/);
  assert.equal(v.meta[A(0)].lat, null, 'a localização não pode sair fora do tema Percurso');
});

test('story com password: nada sai sem desbloquear', async () => {
  const c = new Client();
  const v = await c.ok('GET', '/api/public/secreta');
  assert.equal(v.locked, true); assert.equal(v.blocks, undefined); assert.equal(v.story.cover_asset_id, undefined);
  for (const p of [`assets/${A(1)}/thumb`, `assets/${A(1)}/original`, `assets/${A(1)}/video`, `comments/${A(1)}`, 'people', `people/${ids.person(1)}/thumb`]) {
    assert.equal(await c.status('GET', `/api/public/secreta/${p}`), 403, p);
  }
  assert.equal(await c.status('PUT', `/api/public/secreta/likes/${A(1)}`, { liked: true }, { 'x-visitor': 'v' }), 403);
  assert.equal(await c.status('POST', '/api/public/secreta/unlock', { password: 'nope' }), 401);
  await c.ok('POST', '/api/public/secreta/unlock', { password: 'abre' });
  assert.equal((await c.ok('GET', '/api/public/secreta')).blocks.length, 2);
  assert.equal(await c.status('GET', `/api/public/secreta/assets/${A(1)}/thumb?size=medium`), 200);
  assert.equal(await c.status('GET', `/api/public/secreta/assets/${A(9)}/thumb`), 403, 'foto fora da story');
  // Mudar a password volta a fechar
  await owner.ok('POST', '/api/stories/s2/password', { password: 'nova' });
  assert.equal((await c.ok('GET', '/api/public/secreta')).locked, true);
});

test('grupo: a password do grupo abre as stories lá dentro, e só essas', async () => {
  const c = new Client();
  assert.equal((await c.ok('GET', '/api/g/familia')).locked, true);
  await c.ok('POST', '/api/g/familia/unlock', { password: 'grupo' });
  const g = await c.ok('GET', '/api/g/familia');
  assert.equal(g.stories[0].slug, 'secreta');
  assert.equal((await c.ok('GET', '/api/public/secreta')).locked, false);
  await owner.ok('PUT', '/api/groups/g1/stories', { story_ids: [] });
  assert.equal((await c.ok('GET', '/api/public/secreta')).locked, true);
});

test('grupo: pesquisa por pessoa e por contexto, só dentro do grupo', async () => {
  await owner.ok('PUT', '/api/groups/g1/stories', { story_ids: ['s1', 's2'] });
  const c = new Client();
  for (const p of ['people', 'search?q=cao', `people/${ids.person(1)}/thumb`]) assert.equal(await c.status('GET', `/api/g/familia/${p}`), 403, p);
  await c.ok('POST', '/api/g/familia/unlock', { password: 'grupo' });
  const people = await c.ok('GET', '/api/g/familia/people');
  assert.deepEqual(people.map((p: any) => [p.name, p.count]).sort(), [['Rosa', 1], ['Tomás', 1]], 'a mesma foto em duas stories conta uma vez');
  assert.equal(await c.status('GET', `/api/g/familia/people/${ids.person(1)}/thumb`), 200);
  assert.equal(await c.status('GET', `/api/g/familia/people/${ids.asset(9)}/thumb`), 403, 'pessoa que não aparece no grupo');
  const rosa = await c.ok('GET', `/api/g/familia/search?people=${ids.person(1)}`);
  assert.deepEqual(rosa.items.map((i: any) => i.id), [A(1)]);
  assert.equal(rosa.meta[A(1)].city, null, 'a localização não sai na pesquisa');
  assert.equal(await c.status('GET', `/api/public/${rosa.items[0].slug}/assets/${A(1)}/thumb`), 200, 'as fotos encontradas abrem');
  const dogs = await c.ok('GET', `/api/g/familia/search?q=${encodeURIComponent('Cães')}`);
  assert.equal(mock.smart.at(-1), 'dog', 'o Immich recebe a palavra em inglês');
  assert.deepEqual(dogs.items.map((i: any) => i.id), [A(0)], 'fotos da biblioteca fora do grupo não aparecem');
  const both = await c.ok('GET', `/api/g/familia/search?q=${encodeURIComponent('praia')}&people=${ids.person(2)}`);
  assert.deepEqual(both.items.map((i: any) => i.id), [A(2)], 'com uma pessoa, contam as fotos dela, mesmo que haja melhores na biblioteca');
  assert.equal((await c.ok('GET', `/api/g/familia/search?q=xyz`)).total, 0);
  assert.equal(await c.status('GET', '/api/g/familia/search'), 400);
  await owner.ok('PUT', '/api/groups/g1/stories', { story_ids: [] });
});

test('avisos: só aceita serviços de push conhecidos e quem pode ver', async () => {
  const c = new Client(), ecdh = createECDH('prime256v1'); ecdh.generateKeys();
  const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: ecdh.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } });
  assert.ok((await c.ok('GET', '/api/push/key')).key.length > 80);
  for (const e of ['http://192.168.1.1/x', 'https://192.168.1.1/x', 'https://exemplo.pt/x', 'https://fcm.googleapis.com.exemplo.pt/x', 'https://fcm.googleapis.com:8443/x', 'https://x@fcm.googleapis.com/x', 'nada']) {
    assert.equal(await c.status('POST', '/api/public/islandia/push', sub(e)), 400, e);
  }
  const good = sub('https://fcm.googleapis.com/fcm/send/abc');
  assert.equal(await c.status('POST', '/api/public/islandia/push', { ...good, keys: { p256dh: 'AAAA', auth: 'AAAA' } }), 400);
  await c.ok('POST', '/api/public/islandia/push', good); await c.ok('POST', '/api/public/islandia/push', good);
  await c.ok('POST', '/api/public/islandia/push', sub('https://web.push.apple.com/abc'));
  assert.equal(await c.status('POST', '/api/public/secreta/push', good), 403, 'story com password');
  assert.equal(await c.status('POST', '/api/g/familia/push', good), 403, 'grupo com password');
  const n = () => { const d = new Database(dbPath, { readonly: true }), x = (d.prepare('SELECT COUNT(*) n FROM push_subs').get() as any).n; d.close(); return x; };
  assert.equal(n(), 2);
  await c.ok('POST', '/api/push/off', { endpoint: good.endpoint }); await c.ok('POST', '/api/push/off', { endpoint: 'https://web.push.apple.com/abc' });
  assert.equal(n(), 0);
});

test('aplicação: manifesto e ícone por story e por grupo, sem expor capas protegidas', async () => {
  const c = new Client(), m = await c.ok('GET', '/api/app/s/islandia/manifest'), g = await c.ok('GET', '/api/app/g/familia/manifest');
  assert.deepEqual([m.name, m.scope, m.start_url], ['Islândia', '/islandia', '/islandia']);
  assert.deepEqual([g.name, g.id, g.scope], ['Família', '/g/familia', '/g/familia']);
  const icon = await c.raw('GET', m.icons[1].src);
  assert.equal(icon.headers.get('content-type'), 'image/png'); assert.equal((await sharp(Buffer.from(await icon.arrayBuffer())).metadata()).width, 512);
  assert.equal(await c.status('GET', '/api/app/s/secreta/icon/192'), 404, 'sem ícone próprio nos testes, e nunca a capa');
  assert.equal(await c.status('GET', '/api/app/s/nao-existe/manifest'), 404);
});

test('contas: registo espera aprovação; stories de conta eliminada mantêm-se', async () => {
  const c = new Client(), cred = { email: 'novo@x.pt', password: 'password1' };
  assert.equal(await c.status('POST', '/api/auth/register', { ...cred, name: 'Novo' }), 202);
  assert.equal(await c.status('POST', '/api/auth/login', cred), 403);
  assert.equal(await c.status('GET', '/api/stories'), 401);
  const u = (await owner.ok('GET', '/api/admin/users')).find((x: any) => x.email === 'novo@x.pt');
  await owner.ok('POST', `/api/admin/users/${u.id}/approve`);
  await c.ok('POST', '/api/auth/login', cred);
  const s = await c.ok('POST', '/api/stories', { title: 'Do Novo' });
  assert.equal(await c.status('GET', '/api/stories/s1'), 403);
  assert.equal(await c.status('GET', '/api/admin/users'), 403);
  await owner.ok('DELETE', `/api/admin/users/${u.id}`);
  assert.equal(await c.status('GET', '/api/stories'), 401);
  assert.equal((await owner.ok('GET', `/api/stories/${s.id}`)).story.created_by, 'u1');
});

test('editor: criar, importar, gravar, detectar conflito, publicar', async () => {
  const s = await owner.ok('POST', '/api/stories', { title: 'Nove dias em São Miguel' });
  assert.equal(s.slug, 'nove-dias-em-sao-miguel');
  const albums = await owner.ok('GET', '/api/immich/albums'), shared = await owner.ok('GET', '/api/immich/albums?shared=true');
  assert.ok(shared.length === 1 && albums.length > 1, 'o filtro de álbuns partilhados não depende do parâmetro do Immich');
  const imp = await owner.ok('POST', `/api/stories/${s.id}/import-album`, { album_ids: [ids.album(1)] });
  const used = new Set(imp.blocks.flatMap((b: any) => b.content.asset_ids ?? (b.content.asset_id ? [b.content.asset_id] : [])));
  assert.equal(used.size, 24, 'todas as fotos do álbum entram, sem repetir');
  const saved = await owner.ok('PUT', `/api/stories/${s.id}/blocks`, { rev: imp.rev, blocks: [imp.blocks[1], imp.blocks[0], { type: 'text', content: { markdown: 'Olá' } }] });
  assert.equal(await owner.status('PUT', `/api/stories/${s.id}/blocks`, { rev: imp.rev, blocks: [] }), 409);
  assert.equal(await owner.status('PUT', `/api/stories/${s.id}/blocks`, { rev: saved.rev, blocks: [{ type: 'script', content: {} }] }), 400);
  const now = await owner.ok('GET', `/api/stories/${s.id}`);
  assert.deepEqual(now.blocks.map((b: any) => b.id).slice(0, 2), [imp.blocks[1].id, imp.blocks[0].id]);
  assert.equal(await new Client().status('GET', `/api/public/${s.slug}`), 404, 'rascunho não é público');
  assert.equal(await owner.status('GET', `/api/public/${s.slug}`), 200, 'mas quem o fez pode pré-visualizar');
  await owner.ok('POST', `/api/stories/${s.id}/publish`, { published: true });
  assert.equal(await new Client().status('GET', `/api/public/${s.slug}`), 200);
  assert.equal(await owner.status('PUT', `/api/stories/${s.id}`, { slug: 'islandia' }), 409);
  assert.equal(await owner.status('PUT', `/api/stories/${s.id}`, { slug: 'api' }), 400);
  // Roubar o id de um bloco de outra story não a altera
  await owner.ok('PUT', `/api/stories/${s.id}/blocks`, { rev: null, blocks: [{ id: 's1-a', type: 'text', content: { markdown: 'x' } }] });
  assert.equal((await owner.ok('GET', '/api/stories/s1')).blocks[0].content.title, 'Capa');
});

test('tema Percurso: mostra localização, arredondada', async () => {
  await owner.ok('PUT', '/api/stories/s1', { theme: { id: 'percurso' } });
  const m = (await new Client().ok('GET', '/api/public/islandia')).meta[A(1)];
  assert.equal(m.city, 'Ponta Delgada'); assert.equal(m.lat, 37.74);
});

test('comentários, gostos, pessoas e actividade', async () => {
  const c = new Client(), v = { 'x-visitor': 'v1' };
  await c.ok('POST', `/api/public/islandia/comments/${A(1)}`, { author_name: 'Avó', body: 'Que lindo' });
  await c.ok('POST', '/api/public/islandia/comments/__story__', { author_name: 'Avó', body: 'Adorei' });
  assert.equal(await c.status('POST', `/api/public/islandia/comments/${A(20)}`, { author_name: 'x', body: 'y' }), 403);
  assert.equal((await c.ok('PUT', `/api/public/islandia/likes/${A(1)}`, { liked: true }, v)).count, 2);
  assert.equal((await c.ok('PUT', `/api/public/islandia/likes/${A(1)}`, { liked: true }, v)).count, 2, 'repetir não conta duas vezes');
  assert.equal((await c.ok('PUT', `/api/public/islandia/likes/${A(1)}`, { liked: false }, v)).count, 1);
  assert.deepEqual((await c.ok('GET', '/api/public/islandia/people')).map((p: any) => p.name).sort(), ['Rosa', 'Tomás']);
  const n = await owner.ok('GET', '/api/notifications');
  assert.equal(n[0].payload.story_slug, 'islandia');
  assert.equal((await owner.ok('GET', '/api/social/ranking'))[0].asset_id, A(1));
  const feed = await owner.ok('GET', '/api/social/feed');
  await owner.ok('DELETE', `/api/comments/${feed.find((f: any) => f.body === 'Adorei').id}`);
  assert.equal((await c.ok('GET', '/api/public/islandia/comments/__story__')).length, 0);
  assert.ok((await owner.ok('GET', '/api/social/assets')).length > 0);
  assert.ok((await owner.ok('GET', '/api/admin/comments')).length > 0);
});

test('contribuições: envio em partes, com repetição, até ao Immich', async () => {
  const c = new Client();
  await owner.ok('POST', '/api/stories/s2/password', { password: 'abre' });
  await c.ok('POST', '/api/public/secreta/unlock', { password: 'abre' });
  const file = Buffer.alloc(20 * 1024 * 1024); for (let i = 0; i < file.length; i += 4096) file[i] = i % 251;
  const start = { name: 'férias.jpg', size: file.length, mime: 'image/jpeg', modified: 1786000000000, uploader_name: 'Tio' };
  assert.equal(await c.status('POST', '/api/public/secreta/uploads', start), 400, 'desligado por omissão');
  await owner.ok('PUT', '/api/stories/s2', { contributions_enabled: true });
  assert.equal(await new Client().status('POST', '/api/public/secreta/uploads', start), 403);
  assert.equal(await c.status('POST', '/api/public/secreta/uploads', { ...start, mime: 'text/html' }), 415);
  assert.equal(await c.status('POST', '/api/public/secreta/uploads', { ...start, size: 31 * 1024 * 1024 }), 413);
  const up = await c.ok('POST', '/api/public/secreta/uploads', start), url = `/api/public/secreta/uploads/${up.id}`;
  await c.ok('PUT', `${url}?offset=0`, file.subarray(0, up.chunk));
  await c.ok('PUT', `${url}?offset=0`, file.subarray(0, up.chunk));
  assert.equal(await c.status('POST', `${url}/complete`), 409);
  assert.equal(await c.status('PUT', `${url}?offset=${up.chunk * 2}`, file.subarray(0, 10)), 409);
  for (let o = up.chunk; o < file.length; o += up.chunk) await c.ok('PUT', `${url}?offset=${o}`, file.subarray(o, o + up.chunk));
  await c.ok('POST', `${url}/complete`);
  assert.ok(mock.uploads[0]!.body.includes(file.subarray(0, 100_000)), 'conteúdo chegou intacto');
  assert.ok(mock.uploads[0]!.body.includes(file.subarray(-100_000)));
  assert.deepEqual(fs.readdirSync(path.join(dir, 'uploads')), []);
  const [k] = await owner.ok('GET', '/api/stories/s2/contributions?status=pending');
  assert.equal(k.uploader_name, 'Tio');
  await owner.ok('PATCH', `/api/stories/s2/contributions/${k.id}`, { status: 'approved' });
  assert.equal((await owner.ok('GET', '/api/stories/s2/contributions?status=approved')).length, 1);
});

test('imagens: cache em disco, 304, e um só pedido ao Immich', async () => {
  const c = new Client(), url = `/api/public/islandia/assets/${A(2)}/thumb?size=preview`;
  mock.calls.length = 0;
  const all = await Promise.all(Array.from({ length: 8 }, () => c.raw('GET', url)));
  assert.ok(all.every((r) => r.status === 200 && r.headers.get('content-type') === 'image/jpeg'));
  assert.ok(mock.calls.filter((x) => x.endsWith('/thumbnail')).length <= 1);
  assert.equal(await c.status('GET', url, undefined, { 'if-none-match': all[0]!.headers.get('etag')! }), 304);
  const r = await c.raw('GET', `/api/public/islandia/assets/${A(2)}/video`, undefined, { range: 'bytes=10-19' });
  assert.equal(r.status, 206); assert.equal((await r.arrayBuffer()).byteLength, 10);
});

test('páginas: etiquetas de partilha sem expor stories protegidas', async () => {
  const c = new Client(), get = async (p: string) => (await c.raw('GET', p)).text();
  const open = await get('/islandia'), locked = await get('/secreta');
  assert.match(open, /og:title" content="Islândia"/); assert.match(open, /og:image/);
  assert.match(locked, /protected by a password/); assert.doesNotMatch(locked, /og:image/);
  assert.match(await get('/dashboard'), /<title>Memoire<\/title>/);
  assert.match(open, /href="\/api\/app\/s\/islandia\/manifest"/);
  assert.match(await get('/g/familia'), /href="\/api\/app\/g\/familia\/manifest"/);
  const nested = await get('/g/familia/islandia');
  assert.match(nested, /og:title" content="Islândia"/); assert.match(nested, /href="\/api\/app\/g\/familia\/manifest"/, 'dentro do grupo, a aplicação é a do grupo');
  assert.match(await get('/dashboard'), /href="\/manifest.webmanifest"/);
  const wrong = async (h: Record<string, string>) => (await (await c.raw('POST', '/api/public/secreta/unlock', { password: 'x' }, h)).json() as any).error;
  assert.deepEqual([await wrong({}), await wrong({ 'x-lang': 'pt' }), await wrong({ 'accept-language': 'fr,pt-PT;q=0.8' })], ['Wrong password', 'Password errada', 'Password errada'], 'erros na língua de quem pede');
  assert.equal(await c.status('GET', '/api/nada'), 404);
});

test('mapa das fotos: lugares sempre actuais, sem coordenadas exactas nem fotos escolhidas', async () => {
  const { blocks, story } = await owner.ok('GET', '/api/stories/s1');
  await owner.ok('PUT', '/api/stories/s1', { theme: { id: 'revista' } });
  const map = { type: 'map', content: { mode: 'auto', show_route: true, resolved_markers: [{ lat: 1.23456, lng: 2.34567, asset_id: A(0) }] } };
  await owner.ok('PUT', '/api/stories/s1/blocks', { rev: story.rev, blocks: [...blocks, map] });
  const v = await new Client().ok('GET', '/api/public/islandia'), c = v.blocks.at(-1).content;
  assert.ok(c.places.length > 0); assert.equal(c.resolved_markers, undefined); assert.equal(c.asset_ids, undefined);
  assert.ok(c.places.every((p: any) => p.photos.length && p.photos.every((x: string) => v.meta[x])), "só fotos da story");
  for (const p of c.places) assert.equal(p.lat, Math.round(p.lat * 100) / 100, 'por zona, sem coordenadas exactas');
  assert.equal(v.meta[A(0)].lat, null);
  const now = await owner.ok('GET', '/api/stories/s1'), last = now.blocks.at(-1);
  await owner.ok('PUT', '/api/stories/s1/blocks', { rev: now.story.rev, blocks: [...now.blocks.slice(0, -1), { type: 'grid', content: { asset_ids: [A(20), A(21), A(22)] } }, last] });
  const after = (await new Client().ok('GET', '/api/public/islandia')).blocks.at(-1).content;
  assert.ok(after.places.some((p: any) => p.label === 'Nordeste'), 'fotos novas entram sozinhas no mapa');
});
