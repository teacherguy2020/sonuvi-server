# Public iOS-guided Server installation

## Current — 2026-12-07

Sonuvi Server has distinct immutable signed packages for fresh installs and
existing-server upgrades. The fresh-install release is public; the upgrade
release below is a prepared draft being reconciled by the manager and must not
be used until it is published.

| Use | GitHub Release tag | Publication state | Bootstrap |
| --- | --- | --- | --- |
| New, clean supported Debian 13 ARM64 host | [`server-installer-2026.12.07-no-deadline-54bb9c8d`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.12.07-no-deadline-54bb9c8d) | Public | v1 first-install kit |
| Existing supported Server | `server-upgrade-2026.12.07-no-deadline-54bb9c8d` | Draft; manager reconciliation pending publication | v2 existing-install upgrade kit |

The signed artifacts target reviewed Server source
`b3cf3d5fd8fda15726e972088a24fa93909ca55a`, share release ID
`sonuvi-54bb9c8d0af23ef040351b159e975cb8a5af1421258e408965af9c2075fecc3c`,
and use `expiresAt: null`. This removes an installation deadline; it does not
relax signer, signature, manifest, archive/kit hash, length, SSH host identity,
ownership, pairing, or activation protections.

The old LAN listener remains running only for compatibility with older compiled
clients. It is not the production upgrade dependency for these packages, is not
retired by this change, and has not been accepted as retired. Do not substitute
one package for the other, unpack a first-install archive over an existing
Server, or use GitHub's automatic **Source code** archives.

## Installation boundaries

1. For a first install, prepare a clean supported Debian 13 ARM64 host with
   reachable SSH and administrator/sudo access. The mobile device must be able
   to reach that host.
2. For an existing Server, wait for the exact v2 release to be published, then
   use only its guarded upgrade path and recovery flow.
3. The one-time v1-to-v2 admission remains pinned to the historical December 1
   v1 and December 5 v2 candidate; it is not repinned to December 7. Once
   admitted, ordinary v2 replacement reaches this December 7 v2 kit.
4. Native clients must use their own compiled pins and authenticate the exact
   release before transfer/activation. Native pin updates, installed-client
   confirmation, and full end-to-end first-install/upgrade acceptance remain
   pending the native-owner handoff; publication alone is not that acceptance.

## Pinned identity

| Field | v1 first install | v2 existing-install upgrade |
| --- | --- | --- |
| ARM64 archive | `0df7f5f82436999bebf3f4a30fa3b1c97270a0642120039bbdcc7c7931e1e3fd` / `54152192` bytes | same archive / length |
| Manifest | `41fd8526c3ff5494a535aad58c64ffee6168a7bdfd461900b1a89fb18c3f7697` | same manifest |
| Bootstrap | `ec489381781c85216b6ec57ad762af65bc21dfd8f3146a1f6504fd79281b4816` / `199680` bytes | `0f329e1ffa47153377834cc912b04ea85dd91f3794f97d38e53924fe48f18f11` / `293376` bytes (`sonuvi.gate-c-bootstrap-kit.v2`) |
| Envelope | `ebcb7107dae2db792aac5509ed6149cb7d2ed67a97856f66590f7259fafc7a32` | `7be081be9112269f24eaaf873a1de37715f9997deb309faaace4383edb56724c` |
| Ed25519 signer SPKI SHA-256 | `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg` | same signer |

## Anonymous release verification

From this repository with Node 20 or newer:

```sh
node scripts/verify-public-installer.mjs
node scripts/verify-public-upgrade.mjs
```

Each verifier is pinned to eight exact release assets, accepts only HTTPS GitHub
release-CDN redirects, omits credentials/cookies, uses bounded transfer/time
limits, verifies the signed envelope against the independently pinned signer,
requires `expiresAt: null`, and validates manifest plus exact archive/kit hashes
and lengths. Neither verifier contacts an installation target.

At this revision, only the fresh-install package is public. Do not treat the
upgrade verifier as external download proof until the draft is published and
its external Ubuntu workflow receipt is recorded. Those checks do not replace
native-client or clean-host end-to-end acceptance.
