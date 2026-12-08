import { execFile as execFileCallback } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);

export const PUBLIC_RELEASE_GITHUB_HOST = 'github.com';
export const PUBLIC_RELEASE_REDIRECT_HOST = 'release-assets.githubusercontent.com';
export const PUBLIC_RELEASE_REDIRECT_PATH = '/github-production-release-asset/';
export const PUBLIC_RELEASE_MAX_REDIRECTS = 3;
export const PUBLIC_RELEASE_TIMEOUT_MS = 120000;

export function assertPublicReleaseUrl(url, initial) {
  if (!(url instanceof URL) || !(initial instanceof URL)
    || url.protocol !== 'https:' || url.username || url.password || url.hash || url.port) {
    throw new Error('Unexpected download origin');
  }
  if (url.href === initial.href && initial.hostname === PUBLIC_RELEASE_GITHUB_HOST) return;
  if (url.hostname !== PUBLIC_RELEASE_REDIRECT_HOST
    || !url.pathname.startsWith(PUBLIC_RELEASE_REDIRECT_PATH)) {
    throw new Error('Unexpected download origin');
  }
}

export async function downloadPublicReleaseAsset({ name, baseURL, maxBytes, fetchFn = fetch } = {}) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || !(baseURL instanceof URL)
    || !Number.isSafeInteger(maxBytes) || maxBytes < 0 || typeof fetchFn !== 'function') {
    throw new Error('Invalid public asset request');
  }
  const initial = new URL(name, baseURL);
  let url = initial;
  let response;
  for (let redirects = 0; redirects <= PUBLIC_RELEASE_MAX_REDIRECTS; redirects++) {
    assertPublicReleaseUrl(url, initial);
    response = await fetchFn(url, {
      redirect: 'manual',
      credentials: 'omit',
      signal: AbortSignal.timeout(PUBLIC_RELEASE_TIMEOUT_MS),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error('Missing redirect location');
      url = new URL(location, url);
      continue;
    }
    break;
  }
  if (response?.status !== 200) throw new Error(`Public asset unavailable: ${name}`);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    const value = Buffer.from(chunk);
    bytes += value.length;
    if (bytes > maxBytes) throw new Error(`Public asset too large: ${name}`);
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export function assertExactPublicAsset({ name, bytes, expectedBytes, expectedSha256 } = {}) {
  if (!Buffer.isBuffer(bytes) || !Number.isSafeInteger(expectedBytes) || expectedBytes < 0
    || !/^[a-f0-9]{64}$/.test(expectedSha256 || '')) throw new Error('Invalid public asset pin');
  if (bytes.length !== expectedBytes) throw new Error(`Public asset length mismatch: ${name}`);
  const actual = crypto.createHash('sha256').update(bytes).digest('hex');
  if (actual !== expectedSha256) throw new Error(`Public asset hash mismatch: ${name}`);
}

export async function readBootstrapKitManifest({ archivePath } = {}) {
  if (typeof archivePath !== 'string' || !path.isAbsolute(archivePath)) {
    throw new Error('Invalid bootstrap kit archive');
  }
  try {
    const { stdout } = await execFile('/usr/bin/tar', [
      '--extract', '--file', archivePath, '--to-stdout', '--', 'bootstrap-kit-manifest.json',
    ], { encoding: 'utf8', maxBuffer: 1024 * 1024 });
    const manifest = JSON.parse(stdout);
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
      throw new Error('not an object');
    }
    return manifest;
  } catch {
    throw new Error('Bootstrap kit manifest is invalid');
  }
}

export function assertBootstrapFlavor({ name, metadata, manifest, expectedVersion, expectedContract } = {}) {
  if (name !== `sonuvi-bootstrap-kit-v${expectedVersion}.tar`
    || metadata?.bootstrap?.version !== expectedVersion
    || manifest?.version !== expectedVersion
    || manifest?.contract !== expectedContract) {
    throw new Error('Unexpected bootstrap kit flavor');
  }
}
