// Home playback must not start until Alexa has stopped and the local MPD
// output has been enabled and read back.  Kept small and dependency-injected so
// the production ordering, rather than a test-only coalescer, is exercised.
export function createAlexaLocalOutputSynchronizer({ mpdQueryRaw, mpdHasACK, parseMpdOutputs, log } = {}) {
  let pending = Promise.resolve();

  async function synchronize(modeActive) {
    const enabled = !modeActive;
    const command = enabled ? 'enableoutput 0' : 'disableoutput 0';
    const raw = await mpdQueryRaw(command);
    if (mpdHasACK(raw)) throw new Error(`MPD rejected Alexa Mode local output change: ${command}`);
    const outputs = parseMpdOutputs(await mpdQueryRaw('outputs'));
    const local = outputs.find((output) => output.id === 0) || null;
    if (!local) throw new Error('Local ALSA output not found after Alexa Mode change');
    if (local.enabled !== enabled) throw new Error(`Local ALSA output did not become ${enabled ? 'enabled' : 'muted'}`);
    log?.info?.('[alexa] local ALSA output synchronized', { modeActive: !!modeActive, enabled: local.enabled });
    return local;
  }

  return {
    synchronize(modeActive) {
      pending = pending.catch(() => {}).then(() => synchronize(modeActive));
      return pending;
    },
  };
}

export function createAlexaHomeHandoff({ isAlexaModeActive, needsLocalOutputEnable, stopAlexa, clearAlexaWasPlayingState } = {}) {
  let inFlight = null;

  async function release() {
    // Check this first. clearAlexaWasPlayingState intentionally clears the mode
    // before awaiting output readback; a second Home request in that window must
    // join the transition rather than starting MPD early.
    if (inFlight) return inFlight;
    if (!isAlexaModeActive?.() && !needsLocalOutputEnable?.()) return { released: false };

    inFlight = (async () => {
      if (isAlexaModeActive?.()) await stopAlexa();
      // clear performs enableoutput + outputs readback. Its caller retains the
      // retry-needed flag when either operation fails.
      await clearAlexaWasPlayingState();
      return { released: true };
    })();
    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  }

  return { release };
}
