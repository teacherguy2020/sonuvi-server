import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  assertBootstrapFlavor, assertExactPublicAsset, readBootstrapKitManifest,
} from '../scripts/public-release-verifier.mjs';

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

for (const [version, script] of [[1, 'verify-public-installer.mjs'], [2, 'verify-public-upgrade.mjs']]) {
  test(`v${version} actual caller authenticates tar before reading and passing manifest + contract`, async (t) => {
    const scriptURL = new URL(`../scripts/${script}`, import.meta.url);
    const source = await fs.readFile(scriptURL, 'utf8');
    assert.match(source, /import \{[^}]*\breadBootstrapKitManifest\b[^}]*\} from '\.\/public-release-verifier\.mjs'/);
    // Execute the actual caller's complete pin/manifest/flavor block, not a
    // duplicated helper invocation. Only import.meta needs a function equivalent.
    const start = source.indexOf('  const bootstrapPath =');
    const end = source.indexOf('  for (const [name, pin] of Object.entries(expected.assets))', start);
    assert.ok(start >= 0 && end > start, 'caller must contain the authenticated manifest block');
    const run = new AsyncFunction('fs', 'path', 'releaseRoot', 'bootstrap', 'expected',
      'envelopeBytes', 'metadata', 'assertExactPublicAsset', 'readBootstrapKitManifest',
      'assertBootstrapFlavor', 'scriptURL',
      source.slice(start, end).replaceAll('import.meta.url', 'scriptURL'));
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sonuvi-verifier-caller-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const bootstrap = `sonuvi-bootstrap-kit-v${version}.tar`;
    const archivePath = path.join(root, bootstrap);
    const envelopeBytes = Buffer.from('offline signed-envelope fixture');
    const capsuleURL = new URL(`../scripts/sonuvi-sftp-bootstrap-activate-v${version}.sh`, import.meta.url);
    const capsule = await fs.readFile(capsuleURL);
    const expected = {
      envelope: sha256(envelopeBytes),
      activationCapsule: sha256(capsule), activationCapsuleBytes: capsule.length,
    };
    const manifest = {
      contract: `sonuvi.gate-c-bootstrap-kit.v${version}`, version,
      releaseId: 'sonuvi-62ea3b11df2b4987ac80b2c8723d5c8cbd2d7d406b997fd69eba8dde574871d4',
      keyId: 'sonuvi-lab-gate-c-20261105', target: { os: 'linux', architecture: 'arm64' }, files: [],
    };
    async function writeTar(value) {
      await fs.writeFile(path.join(root, 'bootstrap-kit-manifest.json'), JSON.stringify(value));
      execFileSync('/usr/bin/tar', ['--format=ustar', '--create', '--file', archivePath,
        '--directory', root, 'bootstrap-kit-manifest.json']);
      const bytes = await fs.readFile(archivePath);
      expected.bootstrapBytes = bytes.length;
      expected.bootstrap = sha256(bytes);
    }
    let reads;
    async function check(actualFs = fs) {
      reads = 0;
      let authenticated = false;
      return run(actualFs, path, root, bootstrap, expected, envelopeBytes,
        { bootstrap: { version, sha256: expected.bootstrap } },
        (args) => {
          assertExactPublicAsset(args);
          if (args.name === bootstrap) authenticated = true;
        },
        async (args) => {
          assert.equal(authenticated, true, 'must check exact hash and length before tar parsing');
          reads++;
          return readBootstrapKitManifest(args);
        }, assertBootstrapFlavor, scriptURL);
    }

    await writeTar(manifest);
    await check();
    assert.equal(reads, 1);
    expected.bootstrap = '0'.repeat(64);
    await assert.rejects(check, /hash mismatch/);
    assert.equal(reads, 0);
    await writeTar(manifest);
    expected.bootstrapBytes++;
    await assert.rejects(check, /length mismatch/);
    assert.equal(reads, 0);
    await writeTar(manifest);
    const alteredCapsuleFs = {
      ...fs,
      readFile: async (file, ...args) => {
        if (file instanceof URL && file.href === capsuleURL.href) {
          const changed = Buffer.from(capsule);
          changed[0] ^= 1;
          return changed;
        }
        return fs.readFile(file, ...args);
      },
    };
    await assert.rejects(() => check(alteredCapsuleFs), /hash mismatch/);
    assert.equal(reads, 0);
    const lengthChangedCapsuleFs = {
      ...fs,
      readFile: async (file, ...args) => file instanceof URL && file.href === capsuleURL.href
        ? Buffer.concat([capsule, Buffer.from('x')])
        : fs.readFile(file, ...args),
    };
    await assert.rejects(() => check(lengthChangedCapsuleFs), /length mismatch/);
    assert.equal(reads, 0);
    for (const wrong of [
      { ...manifest, contract: 'wrong' },
      { ...manifest, version: version === 1 ? 2 : 1 },
      { ...manifest, contract: undefined },
      { ...manifest, version: undefined },
    ]) {
      await writeTar(wrong);
      await assert.rejects(check, /Unexpected bootstrap kit flavor/);
      assert.equal(reads, 1);
    }
  });
}
