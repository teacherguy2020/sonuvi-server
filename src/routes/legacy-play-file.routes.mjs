// Legacy /mpd/play-file has two deliberately distinct authenticated callers:
// the paired Home controller is authenticated by the loopback-only controller
// dispatch, while the Alexa public skill retains its established Track Key
// request.  Never infer this from a body field or a client-supplied intent.
export function createLegacyPlayFileHandler({
  authorizeControllerDispatch,
  requireTrackKey,
  releaseAlexaForHomePlayback,
  fetchImpl = fetch,
  moodeBaseUrl,
} = {}) {
  if (typeof requireTrackKey !== 'function') throw new TypeError('requireTrackKey is required');
  if (typeof fetchImpl !== 'function') throw new TypeError('fetchImpl is required');

  return async function legacyPlayFileHandler(req, res) {
    try {
      // A successful controller dispatch is provenance, not merely
      // authentication: it is the paired Home UI asking moOde to take over.
      // Do this once: its replay protection makes a second check fail.
      const homeController = Boolean(authorizeControllerDispatch?.(req));
      if (!homeController && !requireTrackKey(req, res)) return;

      const file = String(req.body?.file || '').trim();
      if (!file) return res.status(400).json({ ok: false, error: 'Missing file' });

      // Validation intentionally precedes the handoff. A failed handoff must
      // leave moOde untouched, including not issuing play_item below.
      if (homeController && typeof releaseAlexaForHomePlayback === 'function') {
        await releaseAlexaForHomePlayback();
      }

      // Alexa's legacy API only supplies the Track Key, so it remains a
      // compatibility bypass here. It cannot be treated as Home provenance;
      // accepting a body/header intent would let any Track-Key caller spoof it.
      const encodedPath = encodeURIComponent(file);
      await fetchImpl(`${moodeBaseUrl}/command/?cmd=play_item%20${encodedPath}`, { cache: 'no-store' });
      return res.json({ ok: true, file });
    } catch (error) {
      return res.status(500).json({ ok: false, error: error?.message || String(error) });
    }
  };
}
