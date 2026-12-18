import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  buildReleaseArtifact,
  verifyReleaseArtifact,
  writeTargetDependencyMetadata,
} from '../src/lib/release-artifact.mjs';
import {
  archiveGateCBootstrapKit,
  createGateCBootstrapKit,
  GATE_C_BOOTSTRAP_KIT_FILES,
  verifyGateCBootstrapKit,
} from '../src/lib/sonuvi-gate-c-bootstrap-kit.mjs';
import {
  GATE_C_BOOTSTRAP_REPLACEMENT_CAPSULE_SHA256,
} from '../src/lib/sonuvi-gate-c-bootstrap-replacement-contract.mjs';
import {
  GATE_C_FIRST_V2_ADMISSION_CAPSULE_SHA256,
} from '../src/lib/sonuvi-gate-c-first-v2-admission-contract.mjs';
import {
  archiveGateCUpgradeBootstrapKit,
  createGateCUpgradeBootstrapKit,
  GATE_C_UPGRADE_BOOTSTRAP_KIT_FILES,
  verifyGateCUpgradeBootstrapKit,
} from '../src/lib/sonuvi-gate-c-upgrade-bootstrap-kit.mjs';

const sourceRoot = path.resolve('.');
const keyId = 'installer-refresh-package-test';
const anchors = Object.freeze({
  [keyId]: '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA1111111111111111111111111111111111111111111=\n-----END PUBLIC KEY-----\n',
});

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function artifactFileBytes(root, relative) {
  return fs.readFile(path.join(root, relative));
}

function manifestPaths(manifest) {
  return new Set(manifest.files.map((entry) => entry.path));
}

async function seedLinuxArm64SharpArtifact(dependencyRoot) {
  // npm ci installs only the runner-native optional Sharp package. This
  // integration test packages the fixed linux/arm64 product target, so replace
  // the host-only Sharp binary with a hermetic representation of that target
  // package before asking the production metadata validator to inventory it.
  // The release builder validates the target dependency inventory; executable
  // native-code validation remains the responsibility of the target build.
  const nodeModules = path.join(dependencyRoot, 'node_modules');
  await fs.rm(path.join(nodeModules, '@img', 'sharp-linux-x64'), { recursive: true, force: true });
  await fs.rm(path.join(nodeModules, '@img', 'sharp-libvips-linux-x64'), { recursive: true, force: true });
  const arm64Package = path.join(nodeModules, '@img', 'sharp-linux-arm64');
  const arm64Artifact = path.join(arm64Package, 'lib', 'sharp-linux-arm64-0.35.5.node');
  if (await fs.access(arm64Artifact).then(() => true).catch(() => false)) return;

  await fs.mkdir(path.join(arm64Package, 'lib'), { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(arm64Package, 'package.json'), JSON.stringify({
    name: '@img/sharp-linux-arm64', version: '0.35.5', os: ['linux'], cpu: ['arm64'],
  }) + '\n', { mode: 0o600 });
  await fs.writeFile(arm64Artifact, 'linux arm64 Sharp fixture artifact\n', { mode: 0o600 });
}

test('combined clean source produces verified fresh and upgrade kits while retaining release runtime inventory', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-installer-refresh-package-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  // Use the checked-out, committed combined source and a disposable copy of
  // the preloaded target dependencies. This exercises the release builder,
  // rather than a fixture or a source-text-only review.
  const dependencies = path.join(root, 'dependencies');
  await fs.mkdir(dependencies, { recursive: true, mode: 0o700 });
  await fs.cp(path.join(sourceRoot, 'node_modules'), path.join(dependencies, 'node_modules'), {
    recursive: true,
    dereference: false,
  });
  // The release builder strips npm command shims before packaging. Remove them
  // here as well: host-created shim symlinks are build conveniences, not part
  // of the target dependency inventory.
  await fs.rm(path.join(dependencies, 'node_modules', '.bin'), { recursive: true, force: true });
  await seedLinuxArm64SharpArtifact(dependencies);
  const targetDependencies = await writeTargetDependencyMetadata({
    dependencyRoot: dependencies,
    packageLockPath: path.join(sourceRoot, 'package-lock.json'),
    target: { os: 'linux', architecture: 'arm64' },
    nodeVersion: process.version,
    npmVersion: '10.9.9',
    buildEnvironment: { method: 'offline-installer-refresh-package-integration' },
  });
  assert.equal(targetDependencies.nativeArtifacts.some((entry) => /sharp-linux-arm64(?:-[0-9.]+)?\.node$/.test(entry)), true);
  assert.equal(targetDependencies.nativeArtifacts.some((entry) => /sharp-linux-x64(?:-[0-9.]+)?\.node$/.test(entry)), false);

  const built = await buildReleaseArtifact({
    sourceWorktree: sourceRoot,
    dependencyRoot: dependencies,
    outputRoot: path.join(root, 'release'),
    buildTimestamp: '2026-12-07T00:00:00.000Z',
    builderVersion: 'installer-refresh-package-integration',
  });
  const verified = await verifyReleaseArtifact({ artifactRoot: built.artifactRoot });
  assert.equal(verified.releaseId, built.releaseId);

  // These are server runtime modules, so they must be recorded in the actual
  // immutable release inventory, not merely mentioned in a source review.
  const releasePaths = manifestPaths(built.manifest);
  const sourcePayloadFiles = [
    'moode-nowplaying-api.mjs',
    'src/lib/controller-web-gateway.mjs',
    'src/lib/moode-metadata.mjs',
    'src/lib/mpd-favorites-playlist.mjs',
    'src/routes/config.library-health-read.routes.mjs',
    'src/routes/favorites.routes.mjs',
    'src/lib/mobile-home-rows.mjs',
    'src/lib/sonuvi-gate-c-first-v2-admission-contract.mjs',
    'src/lib/sonuvi-gate-c-bootstrap-replacement-contract.mjs',
    'src/lib/sonuvi-gate-c-sftp-bootstrap.mjs',
    'scripts/sonuvi-release-stage.mjs',
    'docs/runbooks/sonuvi-server-operations.md',
    'scripts/build-podcast-storage.sh',
    'ops/systemd/var-lib-sonuvi-music-Podcasts.mount.in',
    'ops/systemd/sonuvi-api.service.d/60-podcast-storage.conf',
    'ops/systemd/sonuvi-podcast-nightly.service',
    'ops/systemd/sonuvi-podcast-nightly.timer',
    'ops/moode-metadata/README.md',
    'ops/moode-metadata/moode-metadata-helper.py',
    'ops/moode-metadata/sonuvi-metadata-dispatcher',
    'ops/moode-metadata/sonuvi-metadata.sudoers',
  ];
  for (const relative of sourcePayloadFiles) {
    assert.equal(releasePaths.has(relative), true, `${relative} is absent from the release manifest inventory`);
    assert.deepEqual(
      await artifactFileBytes(built.artifactRoot, relative),
      await artifactFileBytes(sourceRoot, relative),
      `${relative} differs between the combined source and release payload`,
    );
  }

  // Podcast storage is intentionally only an optional staged payload. Its
  // templates and builder are present in the immutable artifact, but cannot
  // carry a site's CIFS credential material or activate a host timer/mount.
  const podcastOptionalFiles = [
    'docs/runbooks/sonuvi-server-operations.md',
    'scripts/build-podcast-storage.sh',
    'ops/systemd/var-lib-sonuvi-music-Podcasts.mount.in',
    'ops/systemd/sonuvi-api.service.d/60-podcast-storage.conf',
    'ops/systemd/sonuvi-podcast-nightly.service',
    'ops/systemd/sonuvi-podcast-nightly.timer',
  ];
  for (const relative of podcastOptionalFiles) {
    const bytes = await artifactFileBytes(built.artifactRoot, relative);
    assert.deepEqual(bytes, await artifactFileBytes(sourceRoot, relative), `${relative} differs between the combined source and release payload`);
    assert.doesNotMatch(bytes.toString('utf8'), /fixture-smb-secret|password=/i, `${relative} must not package site CIFS credentials`);
  }

  // The metadata companion is a separate new-player enrollment template, not
  // credential transport. Keep its signed package inventory narrow and reject
  // any PEM private-key material before a future release can publish it.
  const metadataCompanionFiles = [
    'ops/moode-metadata/README.md',
    'ops/moode-metadata/moode-metadata-helper.py',
    'ops/moode-metadata/sonuvi-metadata-dispatcher',
    'ops/moode-metadata/sonuvi-metadata.sudoers',
  ];
  assert.deepEqual(
    [...releasePaths].filter((relative) => relative.startsWith('ops/moode-metadata/')).sort(),
    metadataCompanionFiles,
    'metadata companion release inventory must contain templates only',
  );
  for (const relative of metadataCompanionFiles) {
    assert.doesNotMatch(
      (await artifactFileBytes(built.artifactRoot, relative)).toString('utf8'),
      /-----BEGIN(?: [A-Z0-9]+)? PRIVATE KEY-----/,
      `${relative} must not package a private key`,
    );
  }

  // The Library Health HTTPS browser repair is emitted only through the
  // immutable public root. Verify its bytes there alongside the gateway and
  // dedicated metadata transport above; a source-only check would miss it.
  const libraryHealthBrowserAsset = 'public/scripts/library-health.js';
  assert.equal(releasePaths.has(libraryHealthBrowserAsset), true, `${libraryHealthBrowserAsset} is absent from the release manifest inventory`);
  assert.deepEqual(
    await artifactFileBytes(built.artifactRoot, libraryHealthBrowserAsset),
    await artifactFileBytes(sourceRoot, 'scripts/library-health.js'),
    'Library Health HTTPS browser asset differs between the combined source and release payload',
  );

  const v1Root = path.join(root, 'bootstrap-kit-v1');
  const v2Root = path.join(root, 'bootstrap-kit-v2');
  const [v1, v2] = await Promise.all([
    createGateCBootstrapKit({ sourceRoot, outputRoot: v1Root, releaseId: built.releaseId, keyId, trustedAnchors: anchors }),
    createGateCUpgradeBootstrapKit({ sourceRoot, outputRoot: v2Root, releaseId: built.releaseId, keyId, trustedAnchors: anchors }),
  ]);
  assert.deepEqual(v1.manifest.files.map((entry) => entry.path), GATE_C_BOOTSTRAP_KIT_FILES);
  assert.deepEqual(v2.manifest.files.map((entry) => entry.path), GATE_C_UPGRADE_BOOTSTRAP_KIT_FILES);
  assert.equal((await verifyGateCBootstrapKit({ kitRoot: v1Root })).releaseId, built.releaseId);
  assert.equal((await verifyGateCUpgradeBootstrapKit({ kitRoot: v2Root })).releaseId, built.releaseId);
  assert.equal(v1.manifest.files.some((entry) => entry.path === 'scripts/sonuvi-existing-install-upgrade.mjs'), false);
  assert.equal(v2.manifest.files.some((entry) => entry.path === 'scripts/sonuvi-existing-install-upgrade.mjs'), true);
  assert.equal(v2.manifest.files.some((entry) => entry.path === 'src/lib/sonuvi-linux-systemd-upgrade.mjs'), true);

  const [v1Archive, v2Archive] = await Promise.all([
    archiveGateCBootstrapKit({ kitRoot: v1Root, archivePath: path.join(root, 'sonuvi-bootstrap-kit-v1.tar') }),
    archiveGateCUpgradeBootstrapKit({ kitRoot: v2Root, archivePath: path.join(root, 'sonuvi-bootstrap-kit-v2.tar') }),
  ]);
  for (const archive of [v1Archive, v2Archive]) {
    assert.ok(archive.bytes > 0);
    assert.match(archive.sha256, /^[a-f0-9]{64}$/);
    assert.equal(sha256(await fs.readFile(archive.archivePath)), archive.sha256);
  }

  // The one-time v1->v2 admission and ordinary v2 replacement have separate,
  // committed capsules. Their hashes are contract pins, so this integration
  // check catches accidental source replacement without changing their bytes.
  assert.equal(
    sha256(await fs.readFile(path.join(sourceRoot, 'scripts/sonuvi-sftp-bootstrap-admit-v2.sh'))),
    GATE_C_FIRST_V2_ADMISSION_CAPSULE_SHA256,
  );
  assert.equal(
    sha256(await fs.readFile(path.join(sourceRoot, 'scripts/sonuvi-sftp-bootstrap-activate-v2.sh'))),
    GATE_C_BOOTSTRAP_REPLACEMENT_CAPSULE_SHA256,
  );
});
