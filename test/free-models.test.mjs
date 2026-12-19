import test from 'node:test';
import assert from 'node:assert/strict';
import { modelIds, score, buildEntries, URLS } from '../public/js/free-models.js';

test('modelIds reads every list shape and drops non-chat and junk entries', () => {
  assert.deepEqual(modelIds(['a', 'b', 'a']), ['a', 'b']);
  assert.deepEqual(modelIds({ data: [{ id: 'models/x-1' }, { id: 'y' }] }), ['x-1', 'y']);
  assert.deepEqual(modelIds([{ name: 'gpt-oss-20b' }, { name: 'flux' }, { name: 'whisper-large' }, { name: 'text-embedding-3' }]), ['gpt-oss-20b']);
  for (const bad of [null, undefined, 5, 'str', {}, { data: 'no' }]) assert.deepEqual(modelIds(bad), []);
  assert.deepEqual(modelIds(['has space', '<script>', 'x'.repeat(200), '']), []);
});

test('score ranks big and reasoning models above small and fast ones', () => {
  assert.ok(score('llama-3.1-405b') > score('llama-3.1-70b'));
  assert.ok(score('llama-3.1-70b') > score('llama-3.2-3b'));
  assert.ok(score('deepseek-r1') > score('gpt-4o-mini'));
  assert.ok(score('gpt-oss-120b') > score('gpt-oss-20b'));
  assert.ok(score('mistral-large') > score('mistral-small'));
  assert.equal(typeof score(''), 'number');
});

test('buildEntries: provider-registry shape, best first, no duplicates, known models skipped', () => {
  const known = [`${URLS.poll}|openai-fast`, `${URLS.llm7}|default`];
  const e = buildEntries({ poll: ['openai-fast', 'llama-3.1-70b', 'x-mini'], llm7: ['default', 'deepseek-r1', 'deepseek-r1'] }, known);
  assert.deepEqual(e.map((x) => x.model).sort(), ['deepseek-r1', 'llama-3.1-70b', 'x-mini']);
  assert.equal(new Set(e.map((x) => x.id)).size, e.length);
  for (let i = 1; i < e.length; i++) assert.ok(e[i - 1].score >= e[i].score);
  const l7 = e.find((x) => x.model === 'deepseek-r1'), po = e.find((x) => x.model === 'llama-3.1-70b');
  assert.equal(l7.url, URLS.llm7); assert.equal(l7.auth, 1); assert.equal(l7.cat, 1);
  assert.equal(po.url, URLS.poll); assert.equal(po.auth, undefined);
  assert.match(l7.id, /^cat-llm7-[a-z0-9-]+$/);
});

test('buildEntries copes with empty input', () => {
  assert.deepEqual(buildEntries({}), []);
  assert.deepEqual(buildEntries({ poll: [], llm7: [] }), []);
});
