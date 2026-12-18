import { PORT, TRACK_KEY } from '../config.mjs';

try {
  if (!TRACK_KEY) throw new Error('Sonuvi Track Key is unavailable');
  const response = await fetch(`http://127.0.0.1:${PORT}/podcasts/nightly-run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-track-key': TRACK_KEY },
    body: '{}',
    redirect: 'error',
    signal: AbortSignal.timeout(3_300_000),
  });
  if (!response.ok) throw new Error(`Podcast maintenance returned HTTP ${response.status}`);
  const { ok, downloaded, skipped, failed, retentionDeleted, retentionFailed } = await response.json();
  if (!ok) throw new Error('Podcast maintenance did not complete');
  console.log(JSON.stringify({ downloaded, skipped, failed, retentionDeleted, retentionFailed }));
  if (failed || retentionFailed) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
