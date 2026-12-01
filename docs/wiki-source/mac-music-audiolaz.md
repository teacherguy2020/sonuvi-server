# Mac Music, AudioLaz and shared ALSA output

**Status: implemented Server observation adapter; external Mac/receiver transport
is installation-specific. Not a generic Server Apple Music playback backend.**

## Audio signal path

The integration topology separates Apple playback/decoding from network transport:

```mermaid
flowchart LR
  Apple[Apple Music or Mac library] --> Music[macOS Music playback]
  Music --> Capture[Mac capture route including BlackHole where configured]
  Capture --> Sender[External AudioLaz sender]
  Sender -->|network PCM transport| Receiver[External Raspberry Pi receiver]
  Receiver --> ALSA[ALSA device]
  ALSA --> DAC[DAC and amplifier]
```

BlackHole is an external virtual audio/capture component, not a Server decoder.
AudioLaz sender/receiver and ALSA device acquisition are outside this repository's
Server adapter. Capture implementations can evolve: the separate native Mac
renderer also has a MusicKit-service capture path. Do not treat Mac Music.app and
the native Mac renderer as one implementation. Nor does MusicKit make protected
Apple Music files exportable to the Server's local-file API.

## Control and state path

```mermaid
flowchart TD
  Operator[Mac operator or native controller] --> Music[Mac playback authority]
  Operator --> Route[External capture and receiver lifecycle]
  Music --> Relay[Private authenticated observation relay]
  Route --> Relay
  Relay -->|fresh state and output attestation| Adapter[Server Mac Music adapter]
  Adapter --> NP[Normalized Now Playing and artwork]
  Adapter --> Hold[MPD playback hold]
  NP --> Clients[Web and native displays]
```

[`mac-music-now-playing.mjs`](../../src/lib/mac-music-now-playing.mjs) consumes a
fixed private JSON observation file, not arbitrary remote control commands. It
requires version 1, a regular bounded-size file no older than eight seconds,
valid playback state/identity, output ownership attestation, two-channel S32_LE
and an accepted output rate (44.1, 48, 88.2, 96, 176.4 or 192 kHz).
It produces `source: mac-music`, `transport: audiolaz-link`, hashed track identity,
metadata, timing, JPEG artwork and source/output fields. Source sample rate and
bitrate are labeled `music-track-properties`, not independently decoded truth.

The Server projection explicitly advertises `controls.allowed: []`, unavailable
Next Up and disabled rating/favorite editing. **Play/pause/seek/next are not
implemented through this adapter.** Mac Music remains authority. Transport controls
in a separate native Mac renderer do not add Mac Music.app controls to Server.
Bearer mobile Now Playing and current artwork have dedicated projections; stale
snapshots expire rather than establish indefinite ownership.

## Output arbitration, interruption and restoration

The API installs an MPD hold while a valid Mac observation exists, using the MPD
service hold provider. Mills physical playback takes precedence for presentation;
the Mac overlay is also suppressed when the effective Alexa plugin is enabled.
Importantly, the raw valid Mac snapshot still participates in the MPD hold even
when the presentation overlay is suppressed. This is not a unified priority arbiter.

Server code does not start/stop the AudioLaz receiver, atomically transfer the DAC,
or universally restore a Mac/MPD queue. External lifecycle tooling must release
shared audio hardware and restore prior state deliberately. Snapshot expiry means
“no fresh attestation,” not proof that the hardware is free or MPD may safely seize it.
See [authority transitions](playback-authority-by-mode.md).

## Sample rate and precise verification boundaries

The Server accepts the rate set above; it does not select the Mac device rate or
prove automatic source-rate switching. Native Mac `MacRenderer/CavalliRoute.swift`
(in the separately maintained Apple source snapshot) prepares an external sender,
requests/acknowledges rate changes, and reads fresh receiver observations. Those
operations belong to the Mac route implementation, not this Server module.

The inspected Server tests verify validation, expiry, artwork, presentation and
source/output separation. They do **not** compare PCM samples or demonstrate
bit-perfect Apple Music transport. No publishable exact AudioLaz capture/comparison
artifact accompanies this module. Accordingly this documentation claims neither
universal bit-perfect playback nor independent 24-bit/192 kHz source verification.

A bounded bit-perfect experiment must use a known decoded PCM reference, record
rate/format/channel/volume/processing settings at every stage, capture receiver PCM,
align samples without hiding changes, and compare sample values/hashes over an
identified interval. Report padding/packing, dropped frames, rate conversion,
gain and channel changes explicitly. Matching ALSA hw_params or Apple “Hi-Res
Lossless” labels is insufficient; a synthetic/reference-file result does not
prove protected Apple Music output is identical. An analog capture cannot prove
digital sample equality.

Evidence: [`mac-music-now-playing.test.mjs`](../../test/mac-music-now-playing.test.mjs),
[`config.moode-audio-info.routes.mjs`](../../src/routes/config.moode-audio-info.routes.mjs),
[`mpd.service.mjs`](../../src/services/mpd.service.mjs), and
[`moode-nowplaying-api.mjs`](../../moode-nowplaying-api.mjs).
See [audio quality](audio-quality-transcoding.md). External AudioLaz/BlackHole
versioned source and reproducible integrity evidence remain an explicit evidence gap.
