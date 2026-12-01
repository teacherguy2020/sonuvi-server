# Sonuvi Server documentation modernization — 2026-12-01

## Scope and source selection

Documentation only. Server baseline: `237cee96c20b165f150496e0e309a1c37bc9688a`.
Separate Apple source inspected read-only: `520d9a365e7486e19a76f57b0edba6d4bf3929f2`.
No application code, API contracts, production configuration, services, native
project or release pins changed. The original Server checkout and unrelated
worktrees were preserved; authoring used a linked Git worktree.

## Files created

Under `docs/wiki-source/`:

- `platform-capabilities.md`: component/status matrix and source/test evidence.
- `openhome-dlna.md`: OpenHome, proxy, queue, identity and media-delivery boundaries.
- `mac-music-audiolaz.md`: separate signal/control diagrams and evidence limits.
- `sonuvi-tvos.md`: pairing, actual catalog-audio path, MusicKit and remote authority.
- `audio-quality-transcoding.md`: provenance, local badge threshold and conversion policy.
- `deployment-storage.md`: runtime/storage/security, installer and NAS boundaries.

This review report is also new.

## Files updated

- Root `README.md`: Server overview/navigation, renderer roles, current release listing;
  preserves the corrected requested DeepWiki badge already present on remote main.
- `docs/README.md`: current ecosystem navigation.
- `docs/runbooks/public-ios-installer.md`: current publication versus historical verifier pins.
- `docs/wiki-source/README.md`, `index.md`: discoverability and repository naming.
- `architecture.md`, `system-overview.md`: replace outdated generated-summary prose
  with source-backed ecosystem roles and catalog/queue identity boundaries.
- `integrations.md`: current integration map and physical-controller abstraction;
  removes stale infrastructure addresses, legacy live-service claims and duplicate
  obsolete Mills surrogate descriptions from this hub.
- `playback-authority-by-mode.md`: multi-source authority map and planned router boundary;
  preserves existing explicit Alexa/Connect/UPnP transition rules.
- `jukebox-priority-model.md`, `mills-throne-integration.md`: current display-only
  Mills behavior and clear supersession of historical surrogate phases.
- `getting-started.md`, `deployment-and-ops.md`, `developer-reference.md`: current
  architecture/deployment pointers instead of silently treating dated examples as current.

## Significant corrections and newly documented capabilities

- Server is the current shared catalog/media/integration service, not only a
  moOde display enhancer or the decoder for every Sonuvi feature.
- iOS directly controls OpenHome renderer/proxy-owned Playlist queues; Server's
  DLNA MediaServer supplies original local bytes and stable UDN association.
- tvOS catalog music traverses Server's ticketed original-media endpoint and
  authenticated native resource loader before AVQueuePlayer. It is not direct
  storage access. Current TV Apple Music uses ApplicationMusicPlayer; older
  “no native Apple Music backend” observations are historical.
- Mac Music publishes fresh state/artwork/output attestation and holds MPD;
  this Server adapter deliberately advertises no transport controls.
- Current Mills selection updates display metadata without starting an MPD surrogate;
  conditional checkpoint restoration preserves intervening user changes.
- Track IDs, MPD queue IDs, OpenHome IDs and native occurrences are distinct.
- Source quality, MusicKit active classification, configured format and measured
  ALSA output are separate evidence, none alone proving sample equality.

## Discrepancies and unresolved evidence

1. Mobile media authorization still defaults omitted `format` to MP3 and permits
   cached conversion when enabled. This differs from original-first intent;
   TV explicitly requests originals. No API behavior changed.
2. December 1 installer publication is newer than the November 15 pins in the
   checked-in public verifier. Release notes were read, not the new payload
   reverified. Native binaries have independent pins. A separate release task
   should reconcile verifier/native package bindings without weakening trust.
3. Versioned external AudioLaz/BlackHole/receiver implementation and exact
   reproducible PCM comparison artifacts are not supplied by this Server adapter.
   The topology is documented with that boundary; no bit-perfect or independent
   protected-source 24/192 claim is made. Codex/operator evidence is needed before
   strengthening those claims.
4. Native sources are private; their revision/path evidence is recorded without
   promising public access or copying private infrastructure details.
5. Existing historical operational pages and generated Wiki HTML remain historical
   supporting material. Canonical Markdown is the indexing authority for this task.
   The static site was built into temporary output for validation, not committed;
   no GitHub Wiki or external DeepWiki reindex action was invoked.

Unified device-aware orchestration, physical-to-Apple-Music playlist routing,
canonical provider merging and production NAS support remain planned. OpenHome
optional actions/persistence and output fidelity remain device-dependent. Guided
Setup remains a preview; download/signature checks do not close clean-install,
reboot or companion acceptance. The SystemMusicPlayer fidelity probe remains
experimental, not the normal TV backend.

No user decision blocks publishing these bounded documentation claims. Further
external transport/fidelity evidence or broader release work requires its own scope.

## Validation

- Repository documentation link checker passed: 226 Markdown and 123 generated HTML
  files at the pre-report validation pass; final run includes this report.
- All five authored Mermaid diagrams parsed successfully with Mermaid 11.12.2
  and an isolated DOM environment.
- Canonical static-site generator built 128 pages to temporary output.
- 64 supporting mocked regressions passed, zero failures/skips: Mac Music, DLNA
  media/runtime, audio-info/source audio, mobile pairing, Mills priority handoff
  and Alexa Home handoff. No live playback or hardware tests performed.
- Initial test environment lacked a usable host Sharp binary; temporary isolated
  dependencies resolved this without changing repository dependencies or lockfiles.
- Git whitespace checks and Markdown-only scope checks passed. Added content was
  scanned for private addresses, host paths and credential patterns, then reviewed.
- No production service, deployment, package, native client or audio device changed.

## Publication

Prepared on `docs/ecosystem-modernization-20261201`, based on remote main.
The final completion response records the exact documentation commit and verified
push result. Publication does not itself prove a DeepWiki indexing pass has run.
