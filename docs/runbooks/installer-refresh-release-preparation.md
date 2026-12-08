# Installer refresh release preparation

This note records the source-preparation boundary for the combined installer
refresh. It is not publication authorization or native rollout acceptance.

## Prepared source checks

The immutable Linux/ARM64 artifact was prepared from reviewed source commit
`b3cf3d5fd8fda15726e972088a24fa93909ca55a` with release ID
`sonuvi-54bb9c8d0af23ef040351b159e975cb8a5af1421258e408965af9c2075fecc3c`.
The signed publication metadata used by the fixed public verifiers is recorded
only after artifact/signature verification:

- fresh installs use `sonuvi-bootstrap-kit-v1.tar`;
- ordinary existing-v2 replacement uses `sonuvi-bootstrap-kit-v2.tar` and its
  committed replacement safeguards;
- the one-time v1-to-v2 admission remains the historical December 1 v1 to
  December 5 v2 candidate. It is not repinned for this refresh; after that
  admission, ordinary replacement reaches the December 7 v2 kit.

The package integration test builds a disposable release artifact with the real
release-artifact and bootstrap-kit APIs. It verifies the artifact inventory
contains the accepted server runtime (including Favorites/mobile, now-playing,
and Gate C contract modules), verifies both kit inventories, and checks the
first-v2 and replacement capsule hashes against their committed contracts.

## Publication and rollout state

The December 7 fresh-install release is publicly published. The corresponding
December 7 upgrade release has a prepared draft and is being reconciled by the
manager before publication. Its verifier pin is source-prepared metadata, not
proof of an anonymous public download or external CI result; do not report
external verifier success until publication receipts and those checks exist.

Both public envelopes use `expiresAt: null` and the independent signing key
identity. Native iPad/iOS pin update, installed-client confirmation, and
first-install/upgrade end-to-end acceptance remain pending the native owner.
This Linux source-preparation environment does not perform that rollout.
