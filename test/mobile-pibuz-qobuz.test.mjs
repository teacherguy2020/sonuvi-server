import assert from 'node:assert/strict';
import test from 'node:test';

import { registerDeprecatedMobileQobuzRoutes } from '../src/lib/qobuz-deprecation.mjs';
import { registerMobileRoutes } from '../src/routes/mobile.routes.mjs';
import { createMobileSessionToken } from '../src/lib/mobile-auth.mjs';

function appFixture() {
  const routes = new Map();
  return { routes, get(path, handler) { routes.set(`GET ${path}`, handler); }, post(path, handler) { routes.set(`POST ${path}`, handler); }, patch(path, handler) { routes.set(`PATCH ${path}`, handler); }, delete(path, handler) { routes.set(`DELETE ${path}`, handler); } };
}
function response() { return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } }; }

test('legacy mobile Qobuz routes return 410 without touching an integration', () => {
  const app = appFixture();
  let authorizeCalls = 0;
  registerDeprecatedMobileQobuzRoutes(app, { authorize: () => { authorizeCalls += 1; return true; } });
  for (const path of ['GET /v1/mobile/qobuz-connect', 'GET /v1/mobile/qobuz-connect/queue', 'POST /v1/mobile/qobuz-connect/play']) {
    const res = response();
    app.routes.get(path)({}, res);
    assert.equal(res.statusCode, 410);
    assert.equal(res.body.code, 'QOBUZ_DEPRECATED');
    assert.doesNotMatch(JSON.stringify(res.body), /secret|token|credential/i);
  }
  assert.equal(authorizeCalls, 3);
});

test('legacy mobile Qobuz routes preserve authentication failures', () => {
  const app = appFixture();
  registerDeprecatedMobileQobuzRoutes(app, { authorize: (_req, res) => { res.status(401).json({ ok: false }); return false; } });
  const res = response();
  app.routes.get('GET /v1/mobile/qobuz-connect')({}, res);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { ok: false });
});

test('registered deprecated mobile Qobuz routes deny anonymous calls and do not touch retired integrations', async () => {
  const app = appFixture();
  let retiredIntegrationCalls = 0;
  registerMobileRoutes(app, {
    enabled: true,
    apiSecret: 'mobile-secret',
    trackIdSecret: 'track-secret',
    getPibuzQobuzSnapshot: async () => { retiredIntegrationCalls += 1; return {}; },
    controlPibuzQobuz: async () => { retiredIntegrationCalls += 1; return {}; },
    savedQobuzQueueService: { capture: async () => { retiredIntegrationCalls += 1; } },
  });

  const anonymous = response();
  await app.routes.get('GET /v1/mobile/qobuz-connect')({ headers: {}, query: {}, params: {}, body: {} }, anonymous);
  assert.equal(anonymous.statusCode, 401);

  const authenticated = response();
  const token = createMobileSessionToken({ secret: 'mobile-secret', deviceId: 'deprecated-route-test' });
  await app.routes.get('POST /v1/mobile/qobuz-connect/saved-queues')({
    headers: { authorization: `Bearer ${token}` }, query: {}, params: {}, body: { title: 'must-not-save' },
  }, authenticated);
  assert.equal(authenticated.statusCode, 410);
  assert.equal(authenticated.body.code, 'QOBUZ_DEPRECATED');
  assert.equal(retiredIntegrationCalls, 0);
});
