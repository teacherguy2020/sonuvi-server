# Public iOS-guided server installation

## Publication status — 2026-12-01

GitHub now publishes [the December 1 first-install package](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.12.01-no-deadline-db47bc6a),
whose release notes identify source `04128096907cd562d38eff2d99cda43412bed42c`
and signed no-deadline policy. This documentation audit read the publication,
not the downloaded payload, and does not re-attest its signature or installation.

**Pin drift:** the repository's `scripts/verify-public-installer.mjs` still
verifies the fixed November 15 package described below. Its success cannot
validate the December 1 package. Native installed binaries also have their own
compiled package pins; publication alone cannot update them. Reconcile these
through a separate authorized release task, not by disabling pin checks.
No code, pins, package or installation was changed in this documentation update.
See [deployment and storage](../wiki-source/deployment-storage.md).

## Historical verified package — 2026-11-15

The signed first-install package is available from the public [GitHub prerelease](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.11.15-no-deadline-2f5fe4d1). The updated iOS production installer retrieves it over normal public HTTPS, without GitHub credentials or access to the maintainer's LAN. Older LAN-bound app binaries must be updated; this is not an App Store or TestFlight release.

### Installation

1. Prepare a clean supported Debian 13 ARM64 machine with SSH, administrator/sudo access, and internet connectivity. The phone/tablet must be able to reach that machine. The package does not create the operating system.
2. Use a Sonuvi iOS build containing the public GitHub installer transport. Open guided server setup, enter the host and SSH login, and verify its SSH host key.
3. Start installation. The app downloads the fixed signed package, verifies its signer, signed non-expiring policy, exact hashes and lengths, and transfers the verified artifacts over pinned SSH. It then guides server ownership, controller pairing and music setup.
4. Configure the external player and library. Optional Remote Access can be set up later. New installations create their own identities and credentials; maintainer state is not included.

This preview is not an AMD64, Docker, standalone terminal, or existing-server upgrade installer. Do not extract its archive over an existing server. Do not use GitHub's automatic **Source code** archives as installation packages.

### Trust and lifecycle

Release ID: `sonuvi-2f5fe4d12b5d6a28145ec7c037b07d5f87b9dfd1df7ae09f67308053bfb2374c`, source `c86ac078f1d2019d37c91d5bce513fd1328f6867`. The eight assets are newly built/signed for the explicit non-expiring policy; the prior publication is not overwritten. Historical `lab` names and handoff markers are retained provenance, not a requirement to reach a laboratory download server.

The app accepts only the fixed GitHub release path and HTTPS release-CDN redirects. GitHub transport uses system certificate trust; the independently compiled Ed25519 signer and release/manifest/archive/bootstrap/envelope pins still authenticate the installer. The target's SSH host-key and server pairing protections are unchanged. Existing-upgrade v2 distribution remains separate and LAN-bound; it is not represented as public-ready.

**The current public installer has no expiration deadline.** Its signed metadata uses `expiresAt: null`; monthly renewal is not required. The original `server-installer-2026.11.15-d43214c4` publication is historical, immutable, and retains its December 15 expiry. Older app binaries must be updated to use the new package.

### Verification

From this repository with Node 20 or newer:

```sh
node scripts/verify-public-installer.mjs
```

This downloads all eight files anonymously, checks the independently pinned signer, signature, explicit no-deadline policy (including future-date checks), checksums, and compiled package identities, then removes only its temporary downloads. It never connects to a Sonuvi installation target. The **Public installer downloads** GitHub Actions workflow runs the same proof on an external Ubuntu runner.

The Apple repository has an opt-in production-path network test (`SONUVI_PUBLIC_INSTALLER_NETWORK_TEST=1`) and deterministic URL/redirect/factory regressions. Download verification is not a complete clean-machine installation. Exact-package clean-target installation, reboot and optional companion acceptance remain tracked in [server #9](https://github.com/teacherguy2020/sonuvi-server/issues/9) and [iOS #9](https://github.com/teacherguy2020/sonuvi-ios/issues/9).

## Non-expiring release policy — 2026-11-15

Brian explicitly requested “no deadline.” New public first-install envelopes use
`expiresAt: null`, signed as part of the descriptor. This is no deadline, not a
far-future timestamp or a verifier bypass. Legacy dated envelopes retain their
original expiry. Missing or malformed policy fields and unsigned edits fail
closed. Signature, signer pin, package/manifest/bootstrap hashes, byte counts,
SSH host verification and ownership checks remain mandatory. Pairing/login
expiry is unrelated and unchanged. Old installed apps require an app update.
The separate existing-install v2 LAN distribution is not republished here.
