# Installer refresh release preparation

This note records the source-preparation boundary for the combined installer
refresh. It is not publication metadata and does not authorize deployment.

## Prepared source checks

Before signing, build the immutable Linux/ARM64 release artifact from the clean
combined source, then generate both fixed bootstrap kits from that same release
identity:

- fresh installs use `sonuvi-bootstrap-kit-v1.tar`;
- existing v2 installs use `sonuvi-bootstrap-kit-v2.tar` and its ordinary
  replacement safeguards;
- the one-time v1-only to v2 admission remains a distinct, pinned operation.
  It is not a replacement operation and must retain the reviewed
  `sonuvi-sftp-bootstrap-admit-v2.sh` bytes.

The package integration test builds a disposable release artifact with the real
release-artifact and bootstrap-kit APIs. It verifies the artifact inventory
contains the accepted server runtime (including Favorites/mobile, now-playing,
and Gate C contract modules), verifies both kit inventories, and checks the
first-v2 and replacement capsule hashes against their committed contracts.

## Publication remains pending

Do not change either public verifier's fixed release ID, URL, archive size,
archive hash, manifest hash, signer, or expiry value in this preparation pass.
Those values do not exist until the manager builds and signs the new artifacts.
The eventual public envelopes must continue to use an explicit `expiresAt: null`
and the actual signing key identity; no placeholder pin, release ID, hash, URL,
or signer is valid.

After the signed artifacts exist, a separate publication-metadata pass must:

1. record the produced immutable artifact and both kit identities;
2. independently verify the signed envelopes and manifests;
3. update the public installer/upgrade verifier pins only with those verified
   values; and
4. perform the native iPad install/upgrade validation outside this Linux source
   preparation environment.
