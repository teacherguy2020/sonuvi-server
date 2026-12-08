# Public iOS-guided Server installation

## Current — 2026-12-05

Sonuvi Server publishes two distinct immutable signed packages on public GitHub
Releases. Anonymous HTTPS retrieval no longer depends on a maintainer Mac or an
OpenClaw listener:

| Use | GitHub Release tag | Bootstrap |
| --- | --- | --- |
| New, clean supported Debian 13 ARM64 host | [`server-installer-2026.12.05-no-deadline-7353655a`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.12.05-no-deadline-7353655a) | v1 first-install kit |
| Existing supported Server | [`server-upgrade-2026.12.05-no-deadline-7353655a`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-upgrade-2026.12.05-no-deadline-7353655a) | v2 existing-install upgrade kit |

Both releases target reviewed Server source
`4250069a337465aa389afc2ebe0076bbcc0fc7a1`, share release ID
`sonuvi-7353655ad9f24f03943e6d52add33213ac2bd66941d0bb312487320588ea3354`,
and have signed `expiresAt: null`. This removes an installation deadline; it
does not relax signer, signature, manifest, archive/kit hash, length, SSH host
identity, ownership, pairing, or activation protections.

The old LAN listener remains running only for compatibility with older compiled
clients. It is not the production upgrade dependency for these published
packages, is not retired by this change, and has not been accepted as retired.
Do not substitute one package for the other, unpack a first-install archive over
an existing Server, or use GitHub's automatic **Source code** archives.

## Installation boundaries

1. For a first install, prepare a clean supported Debian 13 ARM64 host with
   reachable SSH and administrator/sudo access. The mobile device must be able
   to reach that host.
2. For an existing Server, use only the v2 upgrade path for its exact published
   package; preserve its guarded activation and recovery flow.
3. Native clients must use their own compiled pins and authenticate the exact
   release before transfer/activation. Native pin updates, installed-client
   confirmation, and full end-to-end first-install/upgrade acceptance remain
   pending the native-owner handoff; publication alone is not that acceptance.

## Published identity

| Field | v1 first install | v2 existing-install upgrade |
| --- | --- | --- |
| ARM64 archive | `8682f068a529dd570c8566d351540c04f4c275595b4a069c7218cc6b5ef9eaea` / `54105088` bytes | same archive / length |
| Manifest | `409e42f2b1314dd6baaa6434961f2e6214fb79d9f5956b4adaa532394260c912` | same manifest |
| Bootstrap | `82d7e59a7d188ca0a20e84caf24542b1658672cbf25eab4b19733d5bd8fc8e4d` / `199680` bytes | `4a50e64e87ab95a4823316b47b63924e3c91bfb607a5dd1ce92255f065c708f1` / `293376` bytes (`sonuvi.gate-c-bootstrap-kit.v2`) |
| Envelope | `24756d8c7275f1dcce7847fc265f942bb4b18d5fa71454e75b454207c0154529` | `fb7e3d043f663f5fb4e61d8b0475f3a53bbc7e9bf4f00205631e347fedd7aca7` |
| Ed25519 signer SPKI SHA-256 | `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg` | same signer |

## Anonymous release verification

From this repository with Node 20 or newer:

```sh
node scripts/verify-public-installer.mjs
node scripts/verify-public-upgrade.mjs
```

Each verifier downloads its eight fixed release assets anonymously, accepts only
HTTPS GitHub release-CDN redirects, omits credentials/cookies, uses bounded
transfer/time limits, verifies the signed envelope against the independently
pinned signer, requires `expiresAt: null`, and validates the manifest plus exact
archive/kit hashes and lengths. Neither verifier contacts an installation target.
The **Public installer downloads** GitHub Actions workflow runs both proofs on
external Ubuntu runners. These checks do not replace native-client or clean-host
end-to-end acceptance.
