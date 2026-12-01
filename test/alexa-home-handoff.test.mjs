import assert from 'node:assert/strict';
import test from 'node:test';
import { createAlexaHomeHandoff, createAlexaLocalOutputSynchronizer } from '../src/lib/alexa-home-handoff.mjs';

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test('actual handoff helper joins a request that arrives after mode clear and before MPD output readback', async () => {
  const events = [];
  const readback = deferred();
  let modeActive = true;
  let needsEnable = false;
  const output = createAlexaLocalOutputSynchronizer({
    mpdHasACK: (raw) => /^ACK/.test(String(raw)),
    parseMpdOutputs: (raw) => [{ id: 0, enabled: /outputenabled: 1/.test(String(raw)) }],
    mpdQueryRaw: async (command) => {
      events.push(command);
      if (command === 'enableoutput 0') return 'OK\n';
      if (command === 'outputs') return readback.promise;
      throw new Error(`unexpected ${command}`);
    },
  });
  let stops = 0;
  const handoff = createAlexaHomeHandoff({
    isAlexaModeActive: () => modeActive,
    needsLocalOutputEnable: () => needsEnable,
    stopAlexa: async () => { stops += 1; events.push('stop-webhook'); },
    clearAlexaWasPlayingState: async () => {
      modeActive = false; // mirrors production's state update before readback
      try { await output.synchronize(false); needsEnable = false; } catch (error) { needsEnable = true; throw error; }
    },
  });

  const first = handoff.release();
  await Promise.resolve();
  const second = handoff.release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stops, 1);
  assert.deepEqual(events, ['stop-webhook', 'enableoutput 0', 'outputs']);
  readback.resolve('outputid: 0\noutputenabled: 1\nOK\n');
  assert.deepEqual(await Promise.all([first, second]), [{ released: true }, { released: true }]);
  assert.equal(needsEnable, false);
});

test('failed output enable/readback remains retryable without another stop after Alexa mode was cleared', async () => {
  let modeActive = true;
  let needsEnable = false;
  let outputEnabled = false;
  let stops = 0;
  const output = createAlexaLocalOutputSynchronizer({
    mpdHasACK: () => false,
    parseMpdOutputs: (raw) => [{ id: 0, enabled: /outputenabled: 1/.test(String(raw)) }],
    mpdQueryRaw: async (command) => command === 'outputs'
      ? `outputid: 0\noutputenabled: ${outputEnabled ? '1' : '0'}\nOK\n`
      : 'OK\n',
  });
  const handoff = createAlexaHomeHandoff({
    isAlexaModeActive: () => modeActive,
    needsLocalOutputEnable: () => needsEnable,
    stopAlexa: async () => { stops += 1; },
    clearAlexaWasPlayingState: async () => {
      modeActive = false;
      try { await output.synchronize(false); needsEnable = false; } catch (error) { needsEnable = true; throw error; }
    },
  });
  await assert.rejects(handoff.release(), /did not become enabled/);
  assert.equal(needsEnable, true);
  outputEnabled = true;
  assert.deepEqual(await handoff.release(), { released: true });
  assert.equal(stops, 1);
  assert.equal(needsEnable, false);
});

test('stop webhook failure fails closed and a later Home request retries it', async () => {
  let modeActive = true;
  let attempts = 0;
  let clears = 0;
  const handoff = createAlexaHomeHandoff({
    isAlexaModeActive: () => modeActive,
    needsLocalOutputEnable: () => false,
    stopAlexa: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('Alexa stop webhook failed; Home playback was not started');
    },
    clearAlexaWasPlayingState: async () => { clears += 1; modeActive = false; },
  });
  await assert.rejects(handoff.release(), /Home playback was not started/);
  assert.equal(clears, 0);
  assert.deepEqual(await handoff.release(), { released: true });
  assert.equal(attempts, 2);
  assert.equal(clears, 1);
});
