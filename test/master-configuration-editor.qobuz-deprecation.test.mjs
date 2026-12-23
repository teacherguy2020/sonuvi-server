import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

const editor = await fs.readFile(new URL('../scripts/master-configuration-editor.mjs', import.meta.url), 'utf8');

test('configuration editor does not offer retired Qobuz or PiBuz setup controls', () => {
  assert.doesNotMatch(editor, /qobuz|pibuz/i);
});

test('configuration editor retains generic persisted settings and non-Qobuz integration rendering', () => {
  assert.match(editor, /for \(const \[key, schema\] of Object\.entries\(module\.schema\.properties\)\)/);
  assert.match(editor, /draft\.editPlugin\(module\.id,key,next\)/);
  assert.match(editor, /upnp:\['Devices'/);
  assert.match(editor, /radio:\['Music services'/);
});
