import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve();
const read = (file) => readFile(path.join(root, file), 'utf8');

test('current product and moOde maintenance documentation excludes retired Qobuz setup', async () => {
  const [readme, config, overrides, displayState, retirement] = await Promise.all([
    read('README.md'),
    read('CONFIG.md'),
    read('ops/moode-overrides/README.md'),
    read('ops/moode-overrides/display-state/README.md'),
    read('docs/runbooks/qobuz-deprecation.md'),
  ]);

  for (const document of [readme, config, overrides, displayState]) {
    assert.doesNotMatch(document, /qobuz|pibuz/i);
  }
  assert.match(readme, /moOde\/MPD library browsing/);
  assert.match(readme, /UPnP \/ OpenHome/);
  assert.match(config, /UPnP discovery/);
  assert.match(overrides, /AirPlay metadata pipeline/);
  assert.match(overrides, /moode-worker-watchdog/);
  assert.match(overrides, /nowplaying-peppy-targets/);
  assert.match(displayState, /source, output, and stream flags/);
  assert.match(retirement, /retained on disk as inert compatibility\s+data/);
  assert.match(retirement, /QOBUZ_DEPRECATED/);
  assert.match(retirement, /Generic UPnP\/OpenHome and moOde\/MPD maintenance remain independent/);
  assert.match(retirement, /historical security evidence/);
});
