# Public iOS-guided server installation

## Current — 2026-12-01

The signed first-install Server package is available from the public [GitHub prerelease](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.12.01-no-deadline-db47bc6a). It is retrievable over normal public HTTPS without GitHub credentials or access to the maintainer's LAN. The Server verifier and Sonuvi iOS 0.1.1 development build 517 both pin this release. Earlier installed apps retain their compiled pins. See [deployment and storage](../wiki-source/deployment-storage.md).

### Installation

1. Prepare a clean supported Debian 13 ARM64 machine with SSH, administrator/sudo access, and internet connectivity. The phone/tablet must be able to reach that machine. The package does not create the operating system.
2. Use Sonuvi iOS build 517 or another build verified to carry these package pins. Open guided server setup, enter the host and SSH login, and verify its SSH host key.
3. Start installation. The app downloads the fixed signed package, verifies its signer, signed non-expiring policy, exact hashes and lengths, and transfers the verified artifacts over pinned SSH. It then guides server ownership, controller pairing and music setup.
4. Configure the external player and library. Optional Remote Access can be set up later. New installations create their own identities and credentials; maintainer state is not included.

This preview is not an AMD64, Docker, standalone terminal, or existing-server upgrade installer. Do not extract its archive over an existing server. Do not use GitHub's automatic **Source code** archives as installation packages.

### Trust and lifecycle

The immutable published first-install package is bound to:

| Field | Value |
| --- | --- |
| Release ID | `sonuvi-db47bc6a3b0a7ae53527628916e9ab5cfe6eae1b19cc3741f33c425ca260e7ee` |
| Source / current Server runtime | `04128096907cd562d38eff2d99cda43412bed42c` |
| ARM64 archive | `99478404a922ddc6f674b921be9e9c2883f4bfce245ab1328a274cfc03ceb43c` / `54109184` bytes |
| Manifest | `040d3d9d82ed037541d2c2a37f2fdc1973e5886a3977d58ed9ac2518a24ad97d` |
| v1 bootstrap | `dc78044040f8f5ee6d032b5177d04976c9ad54b721fab24d28eb4301afc5be54` / `199680` bytes |
| v1 envelope | `18d2a2f8377447322ca797575a7213111484a0126a06b7ea8d6d9cca0ad22b77` |
| Ed25519 signer | `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg` |

The app accepts only the fixed GitHub release path and HTTPS release-CDN redirects. GitHub transport uses system certificate trust; the independently compiled Ed25519 signer and release/manifest/archive/bootstrap/envelope pins still authenticate the installer. The target's SSH host-key and server pairing protections are unchanged. Historical `lab` names and handoff markers are retained provenance, not a requirement to reach a laboratory download server.

**The current public installer has no expiration deadline.** Its signed metadata uses `expiresAt: null`; monthly renewal is not required. This is a new immutable publication, not an overwrite of older releases.

Existing-server upgrade remains a separate v2 LAN distribution. It uses the same Server release ID, archive, and manifest above, but its v2 bootstrap is `697f1e3509f1c6814ff6ad7847ea9a34547a2df694070cde10a15f7234022042` (`293376` bytes; inventory `28`), with envelope `9cf97854f0da6722333b437bb0c03ac7d59dac00d66464867707e4bc0ff433f2`. Its fixed activation capsule remains `53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d` (`89776` bytes). Both the v1 and v2 envelopes are signed with `expiresAt: null`. The v2 endpoint remains `https://M4-Mac-mini.local:9443/v1/gate-c/releases/sonuvi-db47bc6a3b0a7ae53527628916e9ab5cfe6eae1b19cc3741f33c425ca260e7ee/`; its TLS identity and trust controls are unchanged. It is not public-ready and is not a first-install substitute.

This documentation/verifier-pin update does not build or require another Server runtime package; the Server runtime remains `04128096907cd562d38eff2d99cda43412bed42c`.

### Verification

From this repository with Node 20 or newer:

```sh
node scripts/verify-public-installer.mjs
```

This downloads all eight files anonymously, checks the independently pinned signer, signature, explicit no-deadline policy (including future-date checks), exact checksums and byte counts, and compiled package identities, then removes only its temporary downloads. It never connects to a Sonuvi installation target. The **Public installer downloads** GitHub Actions workflow runs the same proof on an external Ubuntu runner.

The Apple repository has an opt-in production-path network test (`SONUVI_PUBLIC_INSTALLER_NETWORK_TEST=1`) and deterministic URL/redirect/factory regressions. Build 517 verified both native acquisition paths and was installed on an iPhone and iPad. End-to-end clean-host installation, reboot and an actual upgrade on an existing Server still await acceptance. Exact-package clean-target installation, reboot and optional companion acceptance remain tracked in [server #9](https://github.com/teacherguy2020/sonuvi-server/issues/9) and [iOS #9](https://github.com/teacherguy2020/sonuvi-ios/issues/9).

## Non-expiring release policy — 2026-12-01

Brian explicitly requested “no deadline.” New public first-install envelopes use
`expiresAt: null`, signed as part of the descriptor. This is no deadline, not a
far-future timestamp or a verifier bypass. Legacy dated envelopes retain their
original expiry. Missing or malformed policy fields and unsigned edits fail
closed. Signature, signer pin, package/manifest/bootstrap hashes, byte counts,
SSH host verification and ownership checks remain mandatory. Pairing/login
expiry is unrelated and unchanged. Old installed apps require an app update.
The existing-install v2 LAN distribution uses its own signed envelope and bootstrap kit.
