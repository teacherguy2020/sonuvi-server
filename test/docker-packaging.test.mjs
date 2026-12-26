import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import { execFile } from 'node:child_process';
import http from 'node:http';
import { promisify } from 'node:util';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (file) => fs.readFile(path.join(root, file), 'utf8');
const execute = promisify(execFile);

test('production Docker candidate preserves host listener, secret, and artifact boundaries', async () => {
  const [dockerfile, compose, apiEntrypoint, webEntrypoint, apiLauncher, contract, projector] = await Promise.all([
    read('Dockerfile.production'), read('compose.production.yaml'),
    read('docker/production-api-entrypoint.sh'), read('docker/production-web-entrypoint.sh'),
    read('docker/production-api-launcher.mjs'), read('docker/production-listener-contract.mjs'),
    read('docker/production-secret-projection.mjs'),
  ]);

  assert.match(dockerfile, /ARG SONUVI_NODE_MAJOR=20/);
  assert.match(dockerfile, /COPY --from=sonuvi-release \. \/app\//);
  assert.doesNotMatch(dockerfile, /COPY --from=sonuvi-release --chown/);
  assert.doesNotMatch(dockerfile, /chmod -R .*\/app/);
  assert.match(dockerfile, /USER sonuvi/);
  assert.match(dockerfile, /production-api-entrypoint\.sh/);
  assert.match(dockerfile, /production-web-entrypoint\.sh/);

  assert.equal((compose.match(/network_mode: host/g) || []).length, 2);
  assert.doesNotMatch(compose, /^\s+ports:/m);
  assert.doesNotMatch(compose, /^networks:/m);
  assert.match(compose, /SONUVI_API_LISTEN_HOST: 127\.0\.0\.1/);
  assert.match(compose, /SONUVI_LOCAL_HTTPS_ENABLED: "1"/);
  assert.match(compose, /SONUVI_FRESH_BROWSER_HTTPS: "0"/);
  assert.match(compose, /SONUVI_HOST_API_ENV_PROJECTION/);
  assert.doesNotMatch(compose, /env_file:|now-playing\.env|docker\.sock|privileged:|devices:/);
  assert.match(compose, /read_only: true/);
  assert.match(compose, /cap_drop: \[ALL\]/);
  assert.match(compose, /no-new-privileges:true/);
  // Compose parses unquoted commas in a YAML flow sequence as new paths.
  assert.equal(compose.split('tmpfs: ["/tmp:rw,noexec,nosuid,size=64m"]').length - 1, 2);
  // Precreate the container-only traversal parent; runc otherwise makes it 0700.
  assert.ok(dockerfile.includes('/var/lib/sonuvi/protected/integrations /var/lib/sonuvi/protected/integrations/lastfm'));

  assert.match(apiEntrypoint, /SONUVI_API_LISTEN_HOST.*127\.0\.0\.1/);
  assert.match(apiEntrypoint, /SONUVI_LOCAL_HTTPS_ENABLED.*1/);
  assert.match(apiEntrypoint, /verify-current-release\.mjs/);
  assert.match(webEntrypoint, /SONUVI_FRESH_BROWSER_HTTPS.*0/);
  assert.match(webEntrypoint, /SONUVI_LOCAL_HTTPS_ENABLED.*1/);
  assert.match(webEntrypoint, /verify-current-release\.mjs/);
  assert.match(contract, /8445\/127\.0\.0\.1/);
  assert.match(contract, /SONUVI_HARDWARE_ENABLED/);
  assert.match(contract, /ENABLE_DLNA_MEDIA_SERVER/);
  assert.match(apiLauncher, /SONUVI_API_ENV_PROJECTION/);
  assert.match(apiLauncher, /MOBILE_API_SECRET/);
  assert.match(apiLauncher, /verify-release-runtime\.mjs/);
  assert.match(projector, /never shell-sources/);
  assert.match(projector, /fs\.chown/);
  assert.match(projector, /0o440/);


});

test('shared production image leaves listeners to the Compose roles', async () => {
  const [dockerfile, compose] = await Promise.all([read('Dockerfile.production'), read('compose.production.yaml')]);
  assert.doesNotMatch(dockerfile, /(?:^|\s)(?:PORT|SONUVI_API_LISTEN_HOST|SONUVI_WEB_PORT|SONUVI_WEB_HOST|SONUVI_FRESH_BROWSER_HTTPS)(?:=|\s)/m);
  const [api, web] = compose.split(/^  sonuvi-web:$/m);
  assert.match(api, /^      PORT: "3101"$/m);
  assert.match(api, /^      SONUVI_API_LISTEN_HOST: 127\.0\.0\.1$/m);
  assert.doesNotMatch(api, /^      SONUVI_(?:WEB_PORT|WEB_HOST|FRESH_BROWSER_HTTPS):/m);
  assert.match(web, /^      SONUVI_WEB_PORT: "8101"$/m);
  assert.match(web, /^      SONUVI_WEB_HOST: 0\.0\.0\.0$/m);
  assert.doesNotMatch(web, /^      (?:PORT|SONUVI_API_LISTEN_HOST):/m);
});

test('root-side API projection rejects non-root ownership and loader-variable injection', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-api-projection-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const allowlist = path.join(directory, 'allowlist');
  const output = path.join(directory, 'now-playing.json');
  await fs.writeFile(allowlist, 'MOBILE_API_ENABLED\nMOBILE_API_SECRET\nMOBILE_TRACK_ID_SECRET\nTRACK_KEY\nNODE_OPTIONS\n', { mode: 0o600 });
  const run = args => execute(process.execPath, [path.join(root, 'docker/production-secret-projection.mjs'), ...args], {
    env: { MOBILE_API_ENABLED: '1', MOBILE_API_SECRET: 'fixture-api', MOBILE_TRACK_ID_SECRET: 'fixture-track', TRACK_KEY: 'fixture-key' },
  });
  await assert.rejects(run(['--allowlist', allowlist, '--output', output, '--uid', String(process.getuid()), '--gid', String(process.getgid())]), /root:980 exactly/);
  await assert.rejects(run(['--allowlist', allowlist, '--output', output, '--uid', '0', '--gid', '980']), /forbidden projected variable NODE_OPTIONS/);
  assert.equal(await fs.stat(output).then(() => true, () => false), false);
});

test('tracked projection allowlist accepts comments and reaches required-input validation', async () => {
  await assert.rejects(execute(process.execPath, [
    path.join(root, 'docker/production-secret-projection.mjs'),
    '--allowlist', path.join(root, 'ops/docker/docker-api-projection.allowlist'),
    '--output', '/unused-sonuvi-projection-test.json', '--uid', '0', '--gid', '980',
  ], { env: {} }), /required MOBILE_API_ENABLED is absent/);
});

test('production startup order, mount scope, and host-only Avahi lifecycle stay constrained', async () => {
  const [dockerfile, compose, webEntrypoint, launcher, avahi] = await Promise.all([
    read('Dockerfile.production'), read('compose.production.yaml'), read('docker/production-web-entrypoint.sh'),
    read('docker/production-api-launcher.mjs'), import('../docker/production-avahi-entrypoint.mjs'),
  ]);
  assert.match(dockerfile, /chown -R root:root \/app/);
  assert.match(dockerfile, /find \/app -type d -exec chmod 0555/);
  assert.match(dockerfile, /find \/app -type f -exec chmod a\+rX,a-w/);
  assert.match(dockerfile, /chmod 0444 \/usr\/local\/lib\/sonuvi\/\*\.mjs/);
  assert.match(dockerfile, /\/run\/sonuvi-restart/);
  assert.doesNotMatch(dockerfile, /VOLUME/);
  assert.ok(webEntrypoint.includes('production-listener-contract.mjs web\nexec node /app/scripts/serve-public-web.mjs'));
  assert.ok(compose.includes('target: /var/lib/sonuvi/data\n        bind:'));
  assert.doesNotMatch(compose, /browser-local/);
  assert.match(compose, /SONUVI_HOST_DOCKER_ACTIVATION_STATE/);
  assert.doesNotMatch(compose, /SONUVI_HOST_(?:ADMINISTRATOR_IDENTITY|ADMINISTRATOR_SIGNING_KEY|ADMINISTRATOR_VERIFIER|LOCAL_TLS_BUNDLE)/);
  assert.match(compose, /SONUVI_CONTROLLER_WEB_ORIGIN/);
  assert.match(compose, /SONUVI_MOODE_DISPLAY_PROTOCOL/);
  assert.match(compose, /LASTFM_ENV_FILE: \/var\/lib\/sonuvi\/protected\/integrations\/lastfm\/credentials\.env/);

  // v1 display switching is API-only: it needs its own mandatory, read-only
  // source rather than a broad protected mount or the legacy SSH identity.
  const apiCompose = compose.slice(0, compose.indexOf('  sonuvi-web:'));
  const webCompose = compose.slice(compose.indexOf('  sonuvi-web:'));
  assert.match(apiCompose, /source: \${SONUVI_HOST_MOODE_DISPLAY_SSH_ROOT:\?set protected\/display-ssh only}/);
  assert.match(apiCompose, /target: \/var\/lib\/sonuvi\/protected\/display-ssh\n        read_only: true\n        bind: \{ create_host_path: false \}/);
  assert.doesNotMatch(webCompose, /MOODE_DISPLAY_SSH_ROOT|protected\/display-ssh/);
  assert.doesNotMatch(apiCompose, /target: \/var\/lib\/sonuvi\/protected\n/);
  // The image has a traversable protected parent before dropping to UID 994;
  // the bind itself remains read-only and supplies the display material.
  assert.match(dockerfile, /install -d -o root -g root -m 0555[\s\S]*\/var\/lib\/sonuvi\/protected/);
  assert.match(dockerfile, /USER sonuvi/);
  assert.doesNotMatch(compose.slice(0, compose.indexOf('  sonuvi-web:')), /SONUVI_MOODE_STATE_TOKEN_FILE|SONUVI_PEPPY_TOKEN_FILE/);
  assert.match(compose, /SONUVI_SECRETS_ROOT: \/var\/lib\/sonuvi\/protected/);
  assert.match(compose, /SONUVI_MOODE_SSH_ROOT: \/var\/lib\/sonuvi\/protected\/ssh/);
  assert.match(compose, /SONUVI_MOODE_STATE_TOKEN_FILE/);
  assert.match(compose, /SONUVI_PEPPY_TOKEN_FILE/);
  assert.match(compose, /SONUVI_SERVICE_RESTART_POLICY: sonuvi-docker-host-proxy-v1/);
  assert.match(compose, /SONUVI_HOST_RESTART_PROXY_SOCKET/);
  assert.ok(!compose.includes('target: /var/lib/sonuvi/protected\n'));
  assert.doesNotMatch(compose, /docker\.sock|privileged:|devices:|cap_add:|dbus/i);
  assert.match(launcher, /stat\.uid !== 0 \|\| stat\.gid !== 980 \|\| \(stat\.mode & 0o777\) !== 0o440/);
  assert.match(launcher, /name === 'NODE_OPTIONS'/);
  assert.match(await read('docker/production-api-state-contract.mjs'), /administrator-verifier\.json/);
  let received;
  const lifecycle = await avahi.startProductionAvahi({
    env: { SONUVI_EXECUTION_MODE: 'production', SONUVI_STATE_ROOT: '/var/lib/sonuvi' }, getuid: () => 0,
    loadBundle: async options => { assert.deepEqual(options, { stateRoot: '/var/lib/sonuvi', ownerUID: 0 }); return { serverId: 'sonuvi_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }; },
    start: options => { received = options; return { stop() {} }; },
  });
  assert.equal(typeof lifecycle.stop, 'function');
  assert.equal(received.serverId, 'sonuvi_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
});


test('installed host helpers have no checkout imports and the restart proxy exposes only an authenticated scoped contract', async t => {
  const [avahiSource, proxySource, avahiUnit, proxyUnit, apiUnit, webUnit, socketUnit, engineUnit, projectionUnit, containerdUnit, namespaceUnit, engineWrapper, containerdWrapper, namespaceWrapper, cliWrapper, supervisor, pairRecovery, allowlist, runtimeManifest, dockerdConfig] = await Promise.all([
    read('docker/production-avahi-entrypoint.mjs'), read('docker/production-restart-proxy.mjs'),
    read('ops/systemd/sonuvi-docker-avahi.service.template'), read('ops/systemd/sonuvi-docker-restart-proxy.service.template'),
    read('ops/systemd/sonuvi-docker-api.service.template'), read('ops/systemd/sonuvi-docker-web.service.template'),
    read('ops/systemd/sonuvi-docker-restart.socket.template'), read('ops/systemd/sonuvi-docker-private-engine.service.template'),
    read('ops/systemd/sonuvi-docker-api-projection.service.template'), read('ops/systemd/sonuvi-docker-private-containerd.service.template'), read('ops/systemd/sonuvi-docker-private-runtime-namespace.service.template'),
    read('docker/production-private-engine'), read('docker/production-private-containerd'), read('docker/production-private-runtime-namespace'), read('docker/production-private-docker-cli'), read('docker/production-compose-supervisor.mjs'), read('docker/production-pair-recovery'),
    read('ops/docker/docker-api-projection.allowlist'), read('ops/docker/private-runtime.sha256.example'), read('docker/private-dockerd.json'),
  ]);
  for (const source of [avahiSource, proxySource]) assert.doesNotMatch(source, /from ['"]\.{1,2}\//);
  assert.match(avahiSource, /readInstalledLocalTLSBundle/);
  assert.match(proxySource, /sonuvi-docker-api\.service/);
  assert.match(proxySource, /sonuvi-docker-web\.service/);
  assert.match(proxyUnit, /EnvironmentFile=\/var\/lib\/sonuvi\/protected\/restart-proxy\.env/);
  assert.match(proxyUnit, /Requires=sonuvi-docker-restart\.socket/);
  assert.match(socketUnit, /ListenStream=\/run\/sonuvi-restart\/restart\.sock/);
  assert.match(socketUnit, /SocketGroup=980/);
  assert.match(socketUnit, /RemoveOnStop=false/);
  assert.match(projectionUnit, /EnvironmentFile=\/var\/lib\/sonuvi\/protected\/restart-proxy\.env/);
  assert.match(engineUnit, /ExecStartPre=\/opt\/sonuvi\/docker-production\/production-private-engine --validate/);
  assert.match(engineUnit, /ExecStart=\/opt\/sonuvi\/docker-production\/production-private-runtime-namespace enter \/opt\/sonuvi\/docker-production\/production-private-engine/);
  assert.match(engineUnit, /ExecStartPost=\/opt\/sonuvi\/docker-production\/private-docker-cli version/);
  assert.match(engineUnit, /--bridge=none --iptables=false --ip-forward=false --ip-masq=false --userland-proxy=false --live-restore=false/);
  assert.match(engineUnit, /Requires=sonuvi-docker-private-containerd\.service/);
  assert.match(namespaceUnit, /^Type=notify$/m);
  assert.match(namespaceUnit, /^NotifyAccess=all$/m);
  assert.match(namespaceUnit, /^RuntimeDirectory=sonuvi-private-docker$/m);
  assert.match(namespaceUnit, /^RuntimeDirectoryMode=0700$/m);
  assert.match(namespaceWrapper, /systemd-notify --ready/);
  assert.match(namespaceUnit, /PrivateMounts=true/);
  assert.match(namespaceUnit, /ProtectSystem=strict/);
  assert.match(namespaceUnit, /NoNewPrivileges=true/);
  assert.match(namespaceUnit, /Delegate=yes/);
  assert.match(namespaceUnit, /ExecStart=\/opt\/sonuvi\/docker-production\/production-private-runtime-namespace anchor/);
  assert.match(namespaceUnit, /^RequiresMountsFor=\/var\/lib\/sonuvi\/music \/var\/lib\/sonuvi\/music\/Podcasts$/m);
  assert.deepEqual(namespaceUnit.match(/^ReadWritePaths=(.*)$/m)?.[1].split(' ').sort(), [
    '/run/sonuvi-private-docker', '/var/lib/sonuvi/private-docker', '/var/lib/sonuvi/config',
    '/var/lib/sonuvi/data', '/var/lib/sonuvi/cache', '/var/lib/sonuvi/logs',
    '/var/lib/sonuvi/protected/integrations/lastfm', '/var/lib/sonuvi/music/Podcasts',
  ].sort());
  assert.doesNotMatch(namespaceUnit, /^JoinsNamespaceOf=/m);
  for (const unit of [containerdUnit, engineUnit]) {
    assert.match(unit, /Requires=[^\n]*sonuvi-docker-private-runtime-namespace\.service/);
    assert.match(unit, /BindsTo=[^\n]*sonuvi-docker-private-runtime-namespace\.service/);
    assert.match(unit, /PrivateMounts=true/);
    assert.match(unit, /production-private-runtime-namespace enter/);
    assert.doesNotMatch(unit, /^RuntimeDirectory(?:Mode)?=/m);
  }
  assert.match(containerdUnit, /^AmbientCapabilities=CAP_SETUID$/m);
  assert.match(containerdUnit, /^NoNewPrivileges=true$/m);
  assert.match(containerdUnit, /production-private-runtime-namespace enter \/opt\/sonuvi\/docker-production\/production-private-containerd/);
  assert.match(namespaceWrapper, /exec \/usr\/bin\/nsenter --mount=/);
  assert.match(namespaceWrapper, /\/proc\/\$pid\/cgroup/);
  assert.match(namespaceWrapper, /root required/);
  assert.match(engineWrapper, /readonly CONFIG=\/opt\/sonuvi\/docker-production\/private-dockerd\.json/);
  assert.match(engineWrapper, /--config-file=\"\$CONFIG\"/);
  assert.match(engineWrapper, /\$DOCKERD\" --validate/);
  assert.match(engineWrapper, /--ip-masq=false --userland-proxy=false --live-restore=false/);
  assert.doesNotMatch(dockerdConfig, /\"(?:iptables|ip-forward|ip-masq|bridge|userland-proxy|live-restore)\"/);
  assert.match(engineWrapper, /readonly CONTAINERD=\/run\/sonuvi-private-docker\/containerd\/containerd\.sock/);
  assert.match(engineWrapper, /--containerd=\"\$CONTAINERD\"/);
  assert.match(engineWrapper, /readonly ROOT=\/var\/lib\/sonuvi\/private-docker\/engine/);
  assert.match(engineWrapper, /--data-root=\"\$ROOT\"/);
  assert.match(engineWrapper, /readonly PIDFILE=\/run\/sonuvi-private-docker\/dockerd\.pid/);
  assert.match(containerdWrapper, /readonly RUNC=\"\$RUNTIME\/usr\/bin\/runc\"/);
  assert.match(containerdWrapper, /readonly SHIM=\"\$RUNTIME\/usr\/bin\/containerd-shim-runc-v2\"/);
  assert.match(containerdWrapper, /env -i PATH=\"\$RUNTIME\/usr\/bin\"/);
  for (const name of ['containerd-shim-runc-v2', 'runc']) assert.match(runtimeManifest, new RegExp(`usr/bin/${name}`));
  assert.match(engineWrapper, /--pidfile=\"\$PIDFILE\"/);
  assert.match(cliWrapper, /readonly COMPOSE=.*docker-compose/);
  assert.match(cliWrapper, /private Docker endpoint is required/);
  assert.doesNotMatch(cliWrapper, /readonly DOCKER=\/usr\/bin\/docker/);
  for (const unit of [apiUnit, webUnit]) {
    assert.match(unit, /sonuvi-docker-private-engine\.service/);
    assert.match(unit, /Type=notify/);
    assert.match(unit, /NotifyAccess=all/);
    assert.match(unit, /production-compose-supervisor\.mjs/);
    assert.match(unit, /OnFailure=sonuvi-docker-pair-recovery\.service/);
    assert.match(unit, /^KillMode=mixed$/m);
    assert.doesNotMatch(unit, /RemainAfterExit|--no-recreate|\/usr\/bin\/docker/);
  }
  assert.match(supervisor, /--wait-timeout', '90', '--no-deps', '--force-recreate'/);
  assert.match(supervisor, /'rm', '--stop', '--force', role/);
  assert.doesNotMatch(supervisor, /'stop', '--timeout', '30', role/);
  assert.match(supervisor, /is no longer healthy/);
  assert.match(supervisor, /systemd-notify/);
  assert.match(supervisor, /stopPromise \?\?= stop\(\)/);
  assert.match(supervisor, /if \(stopping\) await stopOnce\(\);/);
  assert.match(pairRecovery, /is-active --quiet "\$ENGINE"/);
  assert.match(pairRecovery, /stop sonuvi-docker-web\.service[\s\S]*stop sonuvi-docker-api\.service/);
  assert.match(pairRecovery, /automatic pair recovery intentionally skipped/);
  assert.match(apiUnit, /RequiresMountsFor=\/var\/lib\/sonuvi\/music/);
  assert.match(apiUnit, /production-native-conflict-check/);
  assert.match(projectionUnit, /RuntimeDirectory=sonuvi-api/);
  assert.match(projectionUnit, /RuntimeDirectoryPreserve=yes/);
  assert.match(projectionUnit, /docker-api-projection\.allowlist/);
  assert.match(projectionUnit, /-\/etc\/now-playing\/apns-provider\.env/);
  assert.match(projectionUnit, /-\/var\/lib\/sonuvi\/protected\/runtime-paths\.env/);
  assert.match(allowlist, /SONUVI_RESTART_PROXY_TOKEN/);
  assert.match(avahiUnit, /Requires=sonuvi-docker-api\.service sonuvi-docker-web\.service/);
  assert.match(avahiUnit, /PartOf=sonuvi-docker-api\.service sonuvi-docker-web\.service/);
  assert.doesNotMatch(avahiSource, /timer\.unref/);
  assert.match(avahiUnit, /Conflicts=sonuvi-api\.service sonuvi-web\.service/);
  assert.doesNotMatch(proxyUnit + apiUnit + webUnit, /var\/run\/docker\.sock|DBus|dbus/i);

  const socketPath = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-restart-proxy-')), 'restart.sock');
  t.after(() => fs.rm(path.dirname(socketPath), { recursive: true, force: true }));
  const proxy = await import('../docker/production-restart-proxy.mjs');
  const calls = [];
  await assert.rejects(proxy.startProductionRestartProxy({
    env: { SONUVI_EXECUTION_MODE: 'production', SONUVI_RESTART_PROXY_TOKEN: 'short' }, getuid: () => 0,
  }), /token_invalid/);
  await assert.rejects(proxy.startProductionRestartProxy({
    env: { SONUVI_EXECUTION_MODE: 'production', SONUVI_RESTART_PROXY_TOKEN: 'a'.repeat(32) }, getuid: () => 501,
  }), /host_root_required/);
  const lifecycle = await proxy.startProductionRestartProxy({
    env: { SONUVI_EXECUTION_MODE: 'production', SONUVI_RESTART_PROXY_TOKEN: 'a'.repeat(32) }, getuid: () => 0,
    socketPath, allowTestSocket: true, chmod: async () => {}, chown: async () => {},
    execFileP: async (file, args) => { calls.push([file, args]); return { stdout: 'LoadState=loaded\nActiveState=active\n' }; },
  });
  t.after(() => lifecycle.stop());
  const request = (method, token) => new Promise((resolve, reject) => {
    const req = http.request({ socketPath, path: method === 'GET' ? '/v1/status' : '/v1/restart', method, headers: { authorization: `Bearer ${token}` } }, res => {
      let body = ''; res.on('data', chunk => { body += chunk; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
    });
    req.once('error', reject); req.end();
  });
  assert.equal((await request('GET', 'wrong')).status, 403);
  const status = await request('GET', 'a'.repeat(32));
  assert.equal(status.status, 200); assert.deepEqual(status.body.services, proxy.DOCKER_RESTART_SERVICES);
  assert.equal((await request('POST', 'a'.repeat(32))).status, 202);
  assert.equal((await request('POST', 'a'.repeat(32))).status, 409);
  assert.deepEqual(calls.at(-1), ['/usr/bin/systemctl', ['--no-ask-password', '--no-block', 'restart', ...proxy.DOCKER_RESTART_SERVICES]]);
  assert.equal(calls.filter(([, args]) => args[0] === '--no-ask-password').length, 1);
  assert.equal(proxy.socketActivationFD({ env: {}, pid: 123 }), null);
  assert.throws(() => proxy.socketActivationFD({ env: { LISTEN_FDS: '2', LISTEN_PID: '123' }, pid: 123 }), /socket_activation_invalid/);
});

test('restart proxy claims the gate before asynchronous readiness checks', async t => {
  const proxy = await import('../docker/production-restart-proxy.mjs');
  const socketPath = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-restart-race-')), 'restart.sock');
  t.after(() => fs.rm(path.dirname(socketPath), { recursive: true, force: true }));
  let releaseReady, observedReady;
  const readyStarted = new Promise(resolve => { observedReady = resolve; });
  const readyGate = new Promise(resolve => { releaseReady = resolve; });
  const calls = [];
  const lifecycle = await proxy.startProductionRestartProxy({
    env: { SONUVI_EXECUTION_MODE: 'production', SONUVI_RESTART_PROXY_TOKEN: 'b'.repeat(32) }, getuid: () => 0,
    socketPath, allowTestSocket: true, chmod: async () => {}, chown: async () => {},
    execFileP: async (file, args) => {
      calls.push([file, args]);
      if (args[0] === 'show') { observedReady(); await readyGate; return { stdout: 'LoadState=loaded\nActiveState=active\n' }; }
      return { stdout: '' };
    },
  });
  t.after(() => lifecycle.stop());
  const request = () => new Promise((resolve, reject) => {
    const req = http.request({ socketPath, path: '/v1/restart', method: 'POST', headers: { authorization: `Bearer ${'b'.repeat(32)}` } }, res => {
      let body = ''; res.on('data', chunk => { body += chunk; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
    });
    req.once('error', reject); req.end();
  });
  const first = request();
  await readyStarted;
  assert.equal((await request()).status, 409);
  releaseReady();
  assert.equal((await first).status, 202);
  assert.equal(calls.filter(([, args]) => args[0] === '--no-ask-password').length, 1);
});

test('Docker Avahi adapter preserves native advertisement contract and survives missing children', async () => {
  const native = await import('../src/lib/sonuvi-lan-discovery.mjs');
  const docker = await import('../docker/production-avahi-entrypoint.mjs');
  const interfaces = {
    lo: [{ internal: true, family: 'IPv4', address: '127.0.0.1' }],
    eth0: [{ internal: false, family: 'IPv4', address: '192.168.50.10' }],
    docker0: [{ internal: false, family: 'IPv4', address: '172.17.0.1' }],
    wan0: [{ internal: false, family: 'IPv4', address: '8.8.8.8' }],
  };
  assert.deepEqual(docker.localAdvertisementAddresses(interfaces), native.localAdvertisementAddresses(interfaces));
  const serverId = `sonuvi-${'a'.repeat(43)}`;
  const nativeCalls = [], dockerCalls = [];
  const child = () => ({ once() {}, kill() {} });
  const nativeLifecycle = native.startLocalAdvertisement({ serverId, interfaces: () => interfaces, launch: (file, args) => { nativeCalls.push([file, args]); return child(); } });
  const dockerLifecycle = docker.startLocalAdvertisement({ serverId, interfaces: () => interfaces, launch: (file, args) => { dockerCalls.push([file, args]); return child(); } });
  nativeLifecycle.stop(); dockerLifecycle.stop();
  assert.deepEqual(dockerCalls, nativeCalls);
  let unavailable = 0;
  const resilient = docker.startLocalAdvertisement({ serverId, interfaces: () => interfaces, launch: () => null, onUnavailable: () => { unavailable += 1; } });
  assert.ok(unavailable > 0);
  resilient.stop();
});
