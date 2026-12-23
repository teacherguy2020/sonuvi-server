import assert from 'node:assert/strict';
import test from 'node:test';

import { registerConfigQobuzAccountRoutes } from '../src/routes/config.qobuz-account.routes.mjs';

function appFixture() {
  const routes = new Map();
  return { routes, get(path, handler) { routes.set(path, handler); }, post(path, handler) { routes.set(`POST ${path}`, handler); } };
}
function response() { return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } }; }

test('legacy Qobuz account and release routes are authenticated 410 responses without discovery or control', async () => {
  const app = appFixture();
  let authorized = 0;
  registerConfigQobuzAccountRoutes(app, { authorize: async () => { authorized += 1; return true; } });
  for (const key of ['/config/qobuz/account/status', 'POST /config/qobuz/session/release']) {
    const res = response();
    await app.routes.get(key)({}, res);
    assert.equal(res.statusCode, 410);
    assert.deepEqual(res.body, { ok: false, code: 'QOBUZ_DEPRECATED', error: 'Qobuz integration has been deprecated and is no longer supported.', deprecatedAt: '2026-12-23' });
  }
  assert.equal(authorized, 2);
});

test('legacy Qobuz account routes deny unauthenticated requests before returning the deprecation response', async () => {
  const app = appFixture();
  registerConfigQobuzAccountRoutes(app, {
    authorize: async (_req, res) => { res.status(401).json({ ok: false, code: 'UNAUTHORIZED' }); return false; },
  });
  for (const key of ['/config/qobuz/account/status', 'POST /config/qobuz/session/release']) {
    const res = response();
    await app.routes.get(key)({}, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.code, 'UNAUTHORIZED');
  }
});
