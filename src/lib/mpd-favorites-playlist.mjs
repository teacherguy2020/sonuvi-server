/**
 * Stored-playlist Favorites writer.  This intentionally never touches MPD's
 * active queue: Favorites is a named MPD playlist and is the authority for
 * this feature.
 */
function text(value) {
  return String(value ?? '').trim();
}

function invalidMpdValue(value) {
  return /[\u0000-\u001f\u007f]/.test(String(value ?? ''));
}

function favoriteError(code) {
  const error = new Error('favorite playlist update failed');
  error.code = code;
  return error;
}

export function isMissingFavoritesPlaylistError(error) {
  return error?.code === 'FAVORITES_PLAYLIST_MISSING';
}

export function parseMpdStoredPlaylistFiles(raw) {
  const files = [];
  for (const line of String(raw ?? '').split(/\r?\n/)) {
    if (/^file:/i.test(line)) {
      // MPD emits `file: <URI>`; remove only its protocol separator so a URI
      // itself is not normalized or otherwise changed.
      files.push(line.slice(5).replace(/^ /, ''));
    }
  }
  return files;
}

function isMissingPlaylistAck(raw) {
  const value = String(raw ?? '');
  return /ACK\s*\[50@\d+\]/i.test(value) || /no such playlist/i.test(value);
}

/**
 * Creates a serialized read/modify/write/readback client for one MPD stored
 * playlist.  `onVerifiedFiles` is only called from a successful readback (or
 * a serialized explicit read), keeping the Favorites cache aligned with the
 * response returned to callers.
 */
export function createMpdFavoritesPlaylistWriter({
  playlistName,
  mpdQueryRaw,
  mpdEscapeValue,
  mpdHasACK,
  assertMutation = () => true,
  onVerifiedFiles = () => {},
} = {}) {
  const name = text(playlistName);
  if (!name || invalidMpdValue(name)) throw new TypeError('invalid favorites playlist name');
  if (typeof mpdQueryRaw !== 'function' || typeof mpdEscapeValue !== 'function' || typeof mpdHasACK !== 'function') {
    throw new TypeError('MPD Favorites writer is not configured');
  }

  let tail = Promise.resolve();
  const enqueue = (operation) => {
    const pending = tail.then(operation, operation);
    tail = pending.catch(() => {});
    return pending;
  };
  const quote = (value) => {
    if (invalidMpdValue(value)) throw favoriteError('FAVORITES_INVALID_URI');
    return mpdEscapeValue(String(value));
  };
  const playlistArg = quote(name);

  const checkedQuery = async (command, { allowMissing = false } = {}) => {
    const raw = await mpdQueryRaw(command);
    if (!raw) throw favoriteError('FAVORITES_PLAYLIST_UNAVAILABLE');
    if (mpdHasACK(raw)) {
      if (allowMissing && isMissingPlaylistAck(raw)) throw favoriteError('FAVORITES_PLAYLIST_MISSING');
      throw favoriteError('FAVORITES_PLAYLIST_UNAVAILABLE');
    }
    return raw;
  };
  const readFiles = async () => {
    const raw = await checkedQuery(`listplaylistinfo ${playlistArg}`, { allowMissing: true });
    const files = parseMpdStoredPlaylistFiles(raw);
    onVerifiedFiles(files);
    return files;
  };

  return Object.freeze({
    read: () => enqueue(readFiles),
    set: (uri, wanted) => {
      const file = text(uri);
      if (!file || invalidMpdValue(file)) return Promise.reject(favoriteError('FAVORITES_INVALID_URI'));
      if (typeof wanted !== 'boolean') return Promise.reject(favoriteError('FAVORITES_INVALID_STATE'));
      // Fail before any MPD command when the runtime is read-only.
      try { assertMutation('mpd.write'); } catch (error) { return Promise.reject(error); }
      return enqueue(async () => {
        const before = await readFiles();
        const matching = [];
        before.forEach((entry, index) => { if (entry === file) matching.push(index); });
        let changed = false;

        if (wanted) {
          if (matching.length === 0) {
            await checkedQuery(`playlistadd ${playlistArg} ${quote(file)}`);
            changed = true;
          }
        } else {
          // Stored-playlist positions shift after each delete; delete backwards.
          for (const index of matching.reverse()) {
            await checkedQuery(`playlistdelete ${playlistArg} ${index}`);
            changed = true;
          }
        }

        const verified = await readFiles();
        const isFavorite = verified.some((entry) => entry === file);
        if (isFavorite !== wanted) throw favoriteError('FAVORITES_READBACK_MISMATCH');
        return { changed, isFavorite, files: verified };
      });
    },
  });
}
