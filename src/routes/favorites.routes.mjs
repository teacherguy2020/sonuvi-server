/** Shared legacy/mobile Favorites endpoint handler. */
export function createFavoriteHandler({ fetchCurrentSong, isStreamPath, isAirplayFile, writer } = {}) {
  if (typeof fetchCurrentSong !== 'function' || typeof isStreamPath !== 'function'
    || typeof isAirplayFile !== 'function' || !writer || typeof writer.set !== 'function') {
    throw new TypeError('Favorites route is not configured');
  }

  return async function favoriteHandler(req, res) {
    try {
      const want = Boolean(req?.body?.favorite);
      const requestedFile = String(req?.body?.file ?? '').trim();
      // Resolve this request's target once before queueing the stored-playlist
      // operation, so a changing current song cannot retarget a retry.
      const file = requestedFile || String((await fetchCurrentSong())?.file ?? '').trim();
      if (!file || isStreamPath(file) || isAirplayFile(file)) {
        return res.json({ ok: true, file: file || '', isFavorite: false, disabled: true });
      }
      const result = await writer.set(file, want);
      return res.json({ ok: true, file, isFavorite: result.isFavorite });
    } catch {
      // Do not forward MPD/network/host details to browser or mobile clients.
      return res.status(500).json({ ok: false, error: 'favorite update failed' });
    }
  };
}
