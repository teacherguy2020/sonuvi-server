const DEFAULT_TIMEOUT_MS = 8000;
const HOME_HANDOFF_FAILURE = Symbol('home-handoff-failure');

function failure(message) {
  const error = new Error(`${message}; Home playback was not started`);
  error[HOME_HANDOFF_FAILURE] = true;
  return error;
}

// Kept dependency-injected so the actual production request behavior can be
// exercised without contacting an Alexa webhook in tests.
export async function stopAlexaWebhookForHomeHandoff({
  url,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  now = Date.now,
  AbortControllerImpl = globalThis.AbortController,
} = {}) {
  const configuredUrl = String(url || '').trim();
  if (!configuredUrl) throw failure('Alexa stop webhook URL is not configured');

  let parsed;
  try { parsed = new URL(configuredUrl); } catch { throw failure('Alexa stop webhook URL is invalid'); }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw failure('Alexa stop webhook URL must be http(s)');
  }
  if (typeof fetchImpl !== 'function' || typeof AbortControllerImpl !== 'function') {
    throw failure('Alexa stop webhook is unavailable');
  }

  const boundedTimeoutMs = Math.max(1, Number(timeoutMs) || DEFAULT_TIMEOUT_MS);
  const controller = new AbortControllerImpl();
  let timer = null;
  let timedOut = false;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      try { controller.abort(); } catch {}
      reject(failure(`Alexa stop webhook timed out after ${Math.ceil(boundedTimeoutMs / 1000)} seconds`));
    }, boundedTimeoutMs);
  });

  try {
    const response = await Promise.race([
      Promise.resolve(fetchImpl(parsed.toString(), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source: 'sonuvi-home-handoff', action: 'stop-alexa', ts: now() }),
        signal: controller.signal,
      })),
      timeout,
    ]);
    if (!response?.ok) {
      const status = Number.isInteger(response?.status) ? response.status : 0;
      throw failure(`Alexa stop webhook returned HTTP ${status}`);
    }
  } catch (error) {
    if (timedOut) throw failure(`Alexa stop webhook timed out after ${Math.ceil(boundedTimeoutMs / 1000)} seconds`);
    // Network errors may include the configured URL or its credentials. Never
    // return their text to a Home caller.
    if (error?.[HOME_HANDOFF_FAILURE]) throw error;
    throw failure('Alexa stop webhook failed');
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export { DEFAULT_TIMEOUT_MS as ALEXA_STOP_WEBHOOK_TIMEOUT_MS };
