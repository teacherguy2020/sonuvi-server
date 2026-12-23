import assert from 'node:assert/strict';
import test from 'node:test';

import { registerUpnpRoutes } from '../src/routes/upnp.routes.mjs';

function appFixture() {
  const routes = new Map();
  return { routes, get(path, handler) { routes.set(path, handler); } };
}

function response() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
}

test('generic UPnP browse and search preserve their real timeout errors', async () => {
  const app = appFixture();
  const timeout = () => {
    const error = new Error('internal timeout detail');
    error.code = 'UPNP_TIMEOUT';
    error.status = 502;
    throw error;
  };
  registerUpnpRoutes(app, {
    requireTrackKey: () => true,
    controlPoint: { browse: async () => timeout(), search: async () => timeout() },
  });
  for (const [path, query] of [
    ['/upnp/media-servers/:deviceId/browse', { objectId: '0' }],
    ['/upnp/media-servers/:deviceId/search', { containerId: '0' }],
  ]) {
    const res = response();
    await app.routes.get(path)({ params: { deviceId: 'other-device' }, query }, res);
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.code, 'UPNP_TIMEOUT');
    assert.equal(res.body.error, 'internal timeout detail');
  }
});
