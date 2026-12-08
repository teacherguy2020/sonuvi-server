# Public iOS-guided Server installation

## Current package pins — 2026-12-08 (published)

Sonuvi Server has distinct immutable signed packages for fresh installs and
existing-server upgrades. Both releases are public; all sixteen assets passed anonymous exact-byte,
signature, signer, hash and length verification. External Ubuntu CI remains
pending at this documentation revision; native rollout is not implied.

| Use | GitHub Release tag | Publication state | Bootstrap |
| --- | --- | --- | --- |
| New, clean supported Debian 13 ARM64 host | [`server-installer-2026.12.08-no-deadline-89ac715c`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.12.08-no-deadline-89ac715c) | Public; anonymous proof passed | v1 first-install kit |
| Existing supported Server | [`server-upgrade-2026.12.08-no-deadline-89ac715c`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-upgrade-2026.12.08-no-deadline-89ac715c) | Public; anonymous proof passed | v2 existing-install upgrade kit |

The signed artifacts target reviewed Server source `d99a437e3c5cc131e9934a4ac49846ba832abbdb`, share release ID
`sonuvi-89ac715cd730145ffe668741ee2063cfcea0e1285beb022d4ec428aeb4c6d8cf`, and use `expiresAt: null`. This removes an installation deadline;
it does not relax signer, signature, manifest, archive/kit hash, length, SSH
host identity, ownership, pairing, or activation protections.

The old LAN listener remains retired. Do not restart it: neither distribution
depends on a personal Mac or OpenClaw conversation. Do not substitute one
package for the other, unpack a first-install archive over an existing Server,
or use GitHub's automatic **Source code** archives.

## Installation boundaries

1. For a first install, prepare a clean supported Debian 13 ARM64 host with
   reachable SSH and administrator/sudo access. The mobile device must be able
   to reach that host.
2. For an existing Server, use only the exact published v2 package through its
   guarded upgrade path and recovery flow.
3. The one-time v1-to-v2 admission remains pinned to the historical December 1
   v1 and December 5 v2 candidate; it is not repinned to December 8. Once
   admitted, ordinary v2 replacement reaches this December 8 v2 kit.
4. Native clients must use their own compiled pins and authenticate the exact
   release before transfer/activation. Native pin updates, installed-client
   confirmation, and full end-to-end first-install/upgrade acceptance remain
   separate native-owner work; publication alone is not that acceptance.
5. The new-player moOde metadata companion is separately enrolled: generate a
   dedicated identity, pin the verified host key, install the fixed helper /
   dispatcher / sudoers rule, then verify bounded protocol readback. Neither
   package contains a companion private key or automatically provisions one.

## Pinned identity

| Field | v1 first install | v2 existing-install upgrade |
| --- | --- | --- |
| ARM64 archive | `32dc0afb9446dca38aca3cb5ee6e35cbb18bcb853999abe12407c59575ffb1b6` / `54184960` bytes | same archive / length |
| Manifest | `666a81ef5a90bd9774a0c650e05b097d70e513ace060f6565d179d9949816cd0` | same manifest |
| Bootstrap | `c7b1b7416d137ecc31113f6adb674868ba16551fe94991e7245a97bbd4a29353` / `199680` bytes | `7676b23a6f2142649c23d8ca0e71c2c437b855a7dc92d3f1663abbe2bb572cd2` / `293376` bytes (`sonuvi.gate-c-bootstrap-kit.v2`) |
| Envelope | `6f674725eea5fd49064028f105189271498947c63d5a3ee4d146b2fd26c97deb` | `a4a3de7a245a3f4e9b7ab3c9c38e7d26991e15087fab4063ee04cfc5dfe4c033` |
| Ed25519 signer SPKI SHA-256 | `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg` | same signer |

## Anonymous release verification

From this repository with Node 20 or newer, and only after the matching release
has a publication receipt:

```sh
node scripts/verify-public-installer.mjs
node scripts/verify-public-upgrade.mjs
```

Each verifier is pinned to eight exact release assets, accepts only HTTPS GitHub
release-CDN redirects, omits credentials/cookies, uses bounded transfer/time
limits, verifies the signed envelope against the independently pinned signer,
requires `expiresAt: null`, and validates manifest plus exact archive/kit hashes
and lengths. Neither verifier contacts an installation target.

A successful anonymous verifier run is distribution evidence only. It does not
replace native-client or clean-host end-to-end acceptance, and it does not
enroll a new metadata companion player.
