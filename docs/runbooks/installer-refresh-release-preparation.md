# Installer refresh release preparation

This note records the source-preparation boundary for the combined installer
refresh. It is not publication authorization, a signed-release record, or
native rollout acceptance.

## Prepared source checks

The package integration test builds a disposable Linux/ARM64 release artifact
from the checked-out source using the real release-artifact and bootstrap-kit
APIs. It verifies the immutable inventory contains the reviewed Library Health
HTTPS browser asset, its gateway/runtime metadata modules, and the restricted
moOde metadata companion files. It also verifies both bootstrap-kit inventories
and keeps the first-v2 admission and ordinary v2 replacement capsule hashes
pinned to their separate committed contracts.

The companion files are installation templates only:

- `ops/moode-metadata/README.md`
- `ops/moode-metadata/moode-metadata-helper.py`
- `ops/moode-metadata/sonuvi-metadata-dispatcher`
- `ops/moode-metadata/sonuvi-metadata.sudoers`

They are included in the signed release payload so a manager can perform a
separate, verified enrollment. The package integration test restricts this
companion inventory to those templates and rejects PEM private-key material.
This refresh neither provisions a new moOde host nor enables metadata access
automatically.

## Publication and rollout state

Publication metadata, artifact bytes, signatures, and public verifier pins are
not known at source-preparation time. The release manager must build and sign
the final artifact, verify it, then record the actual hashes and byte counts in
the publication workflow. Do not use placeholder pins and do not repin the
historical first-v2 admission bridge for this refresh.

A new host requires a distinct verified dedicated metadata-companion enrollment:
generate a dedicated identity, verify and pin that host's key, install the
fixed-command helper/dispatcher/sudoers rule, and confirm the bounded protocol
readback. The installer does not make an unconfigured player metadata-ready.

Existing configured players retain their dedicated metadata SSH identity,
state, protocol-user setting, and systemd drop-in unchanged by this refresh.
No companion enrollment mechanism or privileged SSH provisioning is expanded in
this pass. Native client validation and release publication remain the
responsibility of their respective owners.
