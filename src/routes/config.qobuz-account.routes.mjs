import { sendQobuzDeprecated } from '../lib/qobuz-deprecation.mjs';

/**
 * Qobuz account and release endpoints are retained as explicit legacy
 * failures. They intentionally do not discover UPnP devices or contact PiBuZ,
 * so old configuration cannot reactivate the retired integration.
 */
export function buildQobuzAccountStatus() {
  return { ok: false, error: 'Qobuz integration has been deprecated and is no longer supported.', code: 'QOBUZ_DEPRECATED', deprecatedAt: '2026-12-23' };
}

export function registerConfigQobuzAccountRoutes(app, {
  requireTrackKey,
  authorize,
  routePrefix = '/config/qobuz',
} = {}) {
  if (!app) throw new Error('Qobuz account routes require an app');
  const allowed = async (req, res) => authorize
    ? await authorize(req, res)
    : typeof requireTrackKey !== 'function' || requireTrackKey(req, res);
  const deprecated = async (req, res) => {
    if (!await allowed(req, res)) return;
    return sendQobuzDeprecated(res);
  };
  app.get(`${routePrefix}/account/status`, deprecated);
  app.post(`${routePrefix}/session/release`, deprecated);
  return { paths: [`${routePrefix}/account/status`, `${routePrefix}/session/release`] };
}
