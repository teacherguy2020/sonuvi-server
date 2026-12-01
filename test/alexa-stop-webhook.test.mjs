import assert from 'node:assert/strict';
import test from 'node:test';
import { stopAlexaWebhookForHomeHandoff } from '../src/lib/alexa-stop-webhook.mjs';

const secretUrl = 'https://user:super-secret@example.invalid/alexa/stop?token=also-secret';

test('Alexa stop webhook posts the handoff payload and succeeds', async () => {
  let request;
  await stopAlexaWebhookForHomeHandoff({
    url: secretUrl,
    now: () => 1234,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 204 };
    },
  });
  assert.equal(request.url, secretUrl);
  assert.equal(request.options.method, 'POST');
  assert.deepEqual(JSON.parse(request.options.body), {
    source: 'sonuvi-home-handoff', action: 'stop-alexa', ts: 1234,
  });
  assert(request.options.signal);
  assert.equal(request.options.signal.aborted, false);
});

test('Alexa stop webhook fails closed on non-2xx without exposing credentials', async () => {
  await assert.rejects(
    stopAlexaWebhookForHomeHandoff({ url: secretUrl, fetchImpl: async () => ({ ok: false, status: 503 }) }),
    (error) => {
      assert.match(error.message, /HTTP 503/);
      assert.doesNotMatch(error.message, /super-secret|also-secret|example\.invalid/);
      return true;
    },
  );
});

test('Alexa stop webhook sanitizes network errors that include its configured URL', async () => {
  await assert.rejects(
    stopAlexaWebhookForHomeHandoff({
      url: secretUrl,
      fetchImpl: async () => { throw new Error(`connect failed: ${secretUrl}`); },
    }),
    (error) => {
      assert.match(error.message, /Alexa stop webhook failed/);
      assert.doesNotMatch(error.message, /super-secret|also-secret|example\.invalid/);
      return true;
    },
  );
});

test('Alexa stop webhook aborts a hanging fetch at the bounded timeout', async () => {
  let aborted = false;
  await assert.rejects(
    stopAlexaWebhookForHomeHandoff({
      url: secretUrl,
      timeoutMs: 5,
      fetchImpl: async (_url, { signal }) => new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('aborted after ' + secretUrl));
        }, { once: true });
      }),
    }),
    (error) => {
      assert.match(error.message, /timed out after 1 seconds/);
      assert.doesNotMatch(error.message, /super-secret|also-secret|example\.invalid/);
      return true;
    },
  );
  assert.equal(aborted, true);
});
