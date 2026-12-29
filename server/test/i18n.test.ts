import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { readLang, t } from '../src/i18n.ts';
import { translate } from '../src/lib/pt-en.ts';

const src = (fs.readdirSync(new URL('../src', import.meta.url), { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !f.endsWith('i18n.ts'))
  .map((f) => fs.readFileSync(new URL(`../src/${f.replaceAll('\\', '/')}`, import.meta.url), 'utf8')).join('\n');

test('todas as mensagens do servidor têm tradução', () => {
  const keys = new Set([...src.matchAll(/(?:fail\(\d+, |\bt\([\w.()]+, |say\()'([^']+)'/g)].map((m) => m[1]!));
  assert.ok(keys.size > 50, `só encontrei ${keys.size}`);
  for (const k of keys) assert.notEqual(t('pt', k), k, `sem português: ${k}`);
  assert.doesNotMatch(src, /fail\(\d+, ['`][^'`]*[áéíóúãõç]/, 'mensagem escrita em português no código');
});

test('variáveis e escolha da língua', () => {
  assert.equal(t('pt', '{n} new photos', { n: 3 }), '3 fotos novas'); assert.equal(t('en', '{n} new photos', { n: 3 }), '3 new photos');
  assert.equal(t('en', 'New story: {title}', { title: '{n} $&' }), 'New story: {n} $&');
  assert.deepEqual(['pt-BR', ' en-GB;q=0.8', 'fr', 'ptx', undefined].map(readLang), ['pt', 'en', undefined, undefined, undefined]);
});

test('pesquisa: em inglês, só se traduz o que não se confunde', () => {
  assert.equal(translate('gala no porto', 'en'), 'gala no harbour');
  assert.deepEqual(['praia', 'cães', 'pôr do sol', 'por do sol', 'dog on a beach', 'no hats'].map((q) => translate(q, 'en')), ['beach', 'dog', 'sunset', 'sunset', 'dog on a beach', 'no hats']);
  assert.equal(translate('cães na praia', 'pt'), 'dog on beach');
});
