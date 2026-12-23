/**
 * Qobuz support was retired on 2026-12-23 after API access was denied.
 * Legacy routes remain only to give older clients an explicit, safe failure;
 * they do not inspect saved data, credentials, or receiver state.
 */
export const QOBUZ_DEPRECATION = Object.freeze({
  code: 'QOBUZ_DEPRECATED',
  error: 'Qobuz integration has been deprecated and is no longer supported.',
  deprecatedAt: '2026-12-23',
});

export function sendQobuzDeprecated(res) {
  return res.status(410).json({ ok: false, ...QOBUZ_DEPRECATION });
}

export function registerDeprecatedMobileQobuzRoutes(app, { authorize = () => true } = {}) {
  const respond = (req, res) => {
    if (!authorize(req, res)) return;
    return sendQobuzDeprecated(res);
  };
  const base = '/v1/mobile/qobuz-connect';
  app.get(base, respond);
  app.get(`${base}/queue`, respond);
  app.get(`${base}/saved-queues`, respond);
  app.post(`${base}/saved-queues`, respond);
  app.get(`${base}/saved-queues/operations/:operationId`, respond);
  app.get(`${base}/saved-queues/:savedQueueId`, respond);
  app.post(`${base}/saved-queues/:savedQueueId/play`, respond);
  if (typeof app.patch === 'function') app.patch(`${base}/saved-queues/:savedQueueId`, respond);
  app.delete(`${base}/saved-queues/:savedQueueId`, respond);
  app.post(`${base}/release`, respond);
  for (const action of ['play', 'resume', 'pause', 'next', 'previous', 'seek']) app.post(`${base}/${action}`, respond);
  app.post(`${base}/queue/jump`, respond);
  app.get(`${base}/artwork/:artworkRef`, respond);
}
