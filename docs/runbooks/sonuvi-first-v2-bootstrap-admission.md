# Server first-v2 bootstrap admission contract

Status: Server-source implementation plus disposable Linux fixture only. This is
not publication, package signing, target access, or physical acceptance.

## Scope

This contract is the explicit one-time transition from the verified December 1
v1-only bootstrap tree to the already-published v2 bootstrap kit. It is not
v2-to-v2 replacement and never represents v1 as a v2 predecessor. It accepts
only these immutable package identities:

~~~text
v1 release: sonuvi-db47bc6a3b0a7ae53527628916e9ab5cfe6eae1b19cc3741f33c425ca260e7ee
v1 kit:     dc78044040f8f5ee6d032b5177d04976c9ad54b721fab24d28eb4301afc5be54 (199680 bytes)
v1 kit manifest:     411d87d15810ada07c45cfab128ead8c0807c980d6637fa453298212448f13f1
v1 release manifest: 040d3d9d82ed037541d2c2a37f2fdc1973e5886a3977d58ed9ac2518a24ad97d
v2 release: sonuvi-7353655ad9f24f03943e6d52add33213ac2bd66941d0bb312487320588ea3354
v2 kit:     4a50e64e87ab95a4823316b47b63924e3c91bfb607a5dd1ce92255f065c708f1 (293376 bytes)
v2 kit manifest:     3e37e872667f13cc147c4141a46f961a0a3eaf599f2e730a688e1ecf425890ee
v2 release manifest: 409e42f2b1314dd6baaa6434961f2e6214fb79d9f5956b4adaa532394260c912
~~~

The client-delivered capsule is:

~~~text
scripts/sonuvi-sftp-bootstrap-admit-v2.sh
contract: sonuvi.gate-c-first-v2-bootstrap-admission.v1
SHA-256: 9fa9a2dce40fb9f63972630c53bd0fbf20ff52cb7487e1a5125a3e307ff5a756
bytes: 84667
~~~

It is outside the signed Server kit. The signed v1/v2 archives, release
archives, release envelopes, trust anchor, package hashes, and published
assets remain unchanged.

## Typed operations

The only operations are:

1. inspect_first_v2_bootstrap_state
2. admit_first_v2_bootstrap_kit
3. recover_first_v2_bootstrap_admission

## Typed bindings and failures

Every response has the fixed contract, operation, operationId, targetIdentity,
and sshUser binding. Successful inspection adds exactly
`expectedServerReleaseId`, `installedServerManifestSHA256`,
`v1BootstrapReleaseId`, and `v1BootstrapKitSHA256`. Successful admission or
committed recovery adds exactly `initialV2State`, the v1 release/kit pair,
installed release-manifest digest, and the v2 release/kit/byte/manifest pair.
The only short recovery outcomes are `no_recovery_required` and
`aborted_before_promotion`; their deliberately smaller shape cannot be mistaken
for an admission receipt. Failures have only
`contract`, `operation`, `ok`, `code`, `operationId`, `targetIdentity`, and
`sshUser`.

The durable intent carries the same operation/target/account and package
bindings plus `sshUID`, `sshGID`, `signedV1EnvelopeSHA256`,
`signedEnvelopeSHA256`, `v1ManifestSHA256`, `v1TrustAnchorSHA256`, and the
fixed `initialV2State: "absent"`; its journal adds only `state` and `updatedAt`.
The exact 37-code failure vocabulary is:

~~~text
atomic_noreplace_unavailable                 bootstrap_admission_lock_invalid
bootstrap_admission_lock_unavailable         bootstrap_root_invalid
bootstrap_root_permissions_invalid           current_release_mismatch
exclusive_maintenance_required               first_admission_candidate_archive_invalid
first_admission_candidate_copy_failed        first_admission_candidate_digest_invalid
first_admission_candidate_inventory_invalid  first_admission_candidate_size_invalid
first_admission_envelope_invalid             first_admission_journal_failed
first_admission_operation_conflict           first_admission_promotion_failed
first_admission_recovery_required            first_admission_release_mismatch
first_admission_signature_invalid            first_admission_signed_baseline_invalid
first_admission_ssh_user_mismatch            first_admission_state_ambiguous
first_admission_state_invalid                first_admission_target_mismatch
first_admission_trust_anchor_mismatch        first_admission_v1_invalid
first_admission_v2_present                   invalid_arguments
operation_busy                                root_authorization_required
server_release_recovery_pending               staging_directory_invalid
staging_mode_invalid                          staging_owner_invalid
staging_source_invalid                        staging_source_missing
sudo_user_invalid
~~~

Admission binds a bfa_UUIDv4 operation ID to the target identity, authenticated
SSH user, the explicit initialV2State=absent proof, installed v1 Server release
and release-manifest digest, signed v1
kit release/digest/manifest, signed v2 release/digest/length/manifest, and
both signed-envelope byte digests. The capsule requires the SSH account
supplied by the client to equal SUDO_USER and records its resolved UID/GID in
durable evidence.

The v1 signed envelope must authenticate bootstrap version 1, the exact v1
marker, and the currently installed release. The v2 envelope must authenticate
bootstrap version 2, target Linux/arm64, replacement release, and candidate
digest. Both signatures verify against the existing root-owned system trust
anchor. Null signed expiry is accepted as the explicit immutable-release value;
a non-null expiry must be valid and unexpired.

## Initial-state proof and promotion

Before mutable admission work, the root capsule creates and obtains the shared
nonblocking lock:

~~~text
/var/lib/sonuvi-bootstrap/bootstrap-admission.lock
~~~

It rejects a pending Server release transaction, non-empty v2 replacement
history, any unresolved first-admission evidence, and running historical v1 or
v2 bootstrap helpers. Candidate code is never imported or executed.

A supported v1-only origin requires all of the following:

- root-owned mode-0700 bootstrap root and complete mode/owner/no-link v1 tree;
- exact version-1 manifest inventory, file hashes/lengths, marker, and release;
- semantic Ed25519 trust-anchor continuity between system and v1 kit;
- matching signed v1 release metadata and installed current release;
- genuinely absent v2 root.

A verified existing v2 root returns first_admission_v2_present. A symlink,
wrong type, incomplete/corrupt v2 root, or ambiguous state returns
first_admission_state_ambiguous. Missing v2 by itself is never authorization.

The candidate archive is opened no-follow from the authenticated account's
fixed v2 SFTP directory, checked for owner/mode/length/digest while copied to
root-only storage, then extracted with a fixed no-link/no-traversal exact
inventory. Its v2 manifest, marker, release, signer, and semantic trust-anchor
continuity are verified before promotion.

Each published operation persists root-owned mode-0600 `intent.json` and
`journal.json` inside:

~~~text
/var/lib/sonuvi-bootstrap/bootstrap-kit-first-v2-admissions/bfa_<UUID>/
~~~

Creation first uses the bounded private sibling
`.bfa_<UUID>.creating`; it is renamed to `bfa_<UUID>` only after an exact,
root-owned intent and preparing journal have both been durably written. A
recovery for that exact ID may publish this staging directory only after it
re-verifies the recorded target, SSH account/UID/GID, installed release, exact
raw signed v1 manifest digest, v1 kit, and trust anchor before publishing that
staging directory or writing a recovery receipt.

Every durable JSON write retains a narrowly allowlisted receipt rather than
silently ignoring arbitrary dotfiles:

~~~text
.intent.json-intent.tmp
.journal.json-(preparing|prepared|promoted|committed|aborted_before_promotion)-[0-7].tmp
~~~

A receipt must be root-owned regular mode-0600 data with one or two links and
an exact canonical intent-bound JSON byte sequence (or a strict prefix of the
new deterministic journal sequence). A two-link receipt must be the same inode
as its final file; unexpected names, types, ownership, modes, links, payloads,
or detached completed current-journal copies fail closed. Prior state receipts
are deliberately retained when `journal.json` is replaced; recovery never
unlinks or removes evidence.

A complete authenticated intent with an absent or bounded partial journal is
recoverable from root-owned evidence without reopening SFTP. An incomplete, malformed, or
unauthenticated intent is not an authorization proof: it returns `first_admission_recovery_required`, leaves every observed
byte in place, and blocks admission/guarded helpers. The supported automatic
boundary ends there; retain the evidence for reviewed operator investigation
rather than deleting it, inventing a binding, or treating a missing v2 tree as
permission to retry.

The evidence includes explicit original v1 identity and the fixed
initialV2State=absent lineage field. It contains no previous-v2 field and is not consumed by the
v2-to-v2 exchange journal.

Initial promotion uses Linux renameat2 with RENAME_NOREPLACE from the
verified candidate directory to the absent bootstrap-kit-v2 destination.
Unsupported NOREPLACE semantics fail closed with
atomic_noreplace_unavailable. There is no placeholder destination,
RENAME_EXCHANGE initial promotion, copy/delete fallback, or deletion of
retained evidence.

Recovery is operation-bound and reads durable root-owned evidence rather than
reopening a mutable SFTP archive; it remains usable after a client removes a
staged file following a lost reply. Before *any* recovery mutation (including
publishing `.bfa_<UUID>.creating`), it rechecks the exact raw v1 manifest
SHA-256 against both the intent and the pinned signed v1 digest. A complete
intent plus a missing/partial bounded journal resolves to a terminal
`aborted_before_promotion` result only while v2 remains absent, or commits a
verified candidate-active result after promotion. A verified `promoted` journal
advances directly to `committed`; it never replays the same transition. If a
crash reached a terminal journal rename before its receipt link, recovery adds
only that bounded hard-link receipt and retains all prior evidence.
Malformed/incomplete intent or ambiguous retained state blocks normal helpers
rather than reopening admission. A repeat request with the same exact bindings
returns already_admitted only after the current target/account, installed signed
v1 release manifest, root v2 tree, and retained v1 evidence re-verify.

First admission changes only v2 bootstrap evidence/tree. It does not alter the
Server current release, systemd services, account credentials, pairings,
configuration, library, history, or v1 tree. The disposable fixture therefore
requires byte-identical legacy configuration and protected-state files through
admission itself.

That admission invariant is distinct from a later guarded existing-release
activation. The immutable v2 release already contains its authorized
master-configuration migration: only after release activation has stopped the
services may it convert legacy configuration into
`sonuvi-master-configuration` v1. The activation transaction retains the exact
legacy configuration in its bound
`release-upgrade-backups/<transaction>/master-migration/master-*/` rollback
backup and manifest; it is not permission for admission to change configuration.

## Normal guarded upgrade after admission

The existing three client-pinned guard commands remain the only way to invoke
replaceable v2 release helpers:

~~~sh
node --input-type=module -e 'import {gateCBootstrapAdmissionCommand as c} from "./src/lib/sonuvi-gate-c-bootstrap-replacement-contract.mjs"; for (const x of ["stageRelease","activateExisting","recoverExisting"]) console.log(c(x))'
~~~

The guard now validates committed first-admission evidence when its root is
present: complete retained v1 inventory/marker/manifest/anchor continuity,
one committed bfa lineage, a matching complete first v2 kit (active or
retained by later v2 replacement history), and unchanged existing
multi-generation v2 history checks. Existing historical v2-only deployments
without a first-admission root remain supported.

The operation names and fixed sudo/flock framing remain stable, but each full
client-delivered command changed because its self-contained guard now carries
the first-admission lineage validator. For the default password-authorized
builder, the UTF-8 full-command identities at this source revision are:

~~~text
stageRelease:       59136 bytes, SHA-256 05c76970f83c22ddbebd67872c2075da847bfa16f4c3fbae1191fcce70abce7d
activateExisting:   59148 bytes, SHA-256 9c1b902c21b8fcd3e6badbe73e3f88b58a61d93bb7b7ef80a1b1bdde45d86026
recoverExisting:    59150 bytes, SHA-256 63ddcafc44523763175fd6d1d893884e577e102f9386d7a16b36146e7f6ca5fe
~~~

The read-only cross-repository verifier compares the complete command strings,
not only these digest receipts.

## Native integration and cross-repository verification

Native integration is a separate owner task. It must embed this exact capsule
in SonuviGateCFirstV2BootstrapAdmission.swift, pin its digest/length, bind all
three typed operations and first-admission failure vocabulary, persist the
operation checkpoint before invocation, and use the existing fixed guarded
stage/activate/recover commands only after a bound admission response.

Run the read-only verifier before signing:

~~~sh
node scripts/verify-ios-bootstrap-contract.mjs /path/to/clean/iOS-worktree
~~~

It compares both executable capsules byte-for-byte, validates the existing
three full guard commands, and requires the new first-admission operation,
evidence-root, and typed-failure vocabulary. It does not generate or modify
native source.

## Disposable fixture

The actual-artifact, systemd-dependent fixture is intentionally separate from
the historical-v2 replacement fixture:

~~~sh
scripts/test-linux-first-v2-admission-fixture.sh
~~~

It verifies artifact-manifest.json before mount, requires an ARM64 Docker
engine, mounts fresh and upgrade artifact directories read-only, creates a
real December 1 v1 fresh-install baseline using the immutable v1 capsule/kit
and release archive, seeds independent identity/pairings/config/library/history
fixture state (including a valid `now-playing.browse-index.v2` catalog, because
a schema-less catalog is correctly rejected by the immutable candidate), and
requires all of those legacy bytes—including configuration—through admission.
Only the subsequent guarded existing-release activation may perform the
already-authorized master-configuration migration. After that activation, the
fixture validates the master schema and explicitly mapped legacy paths/settings,
checks protected credentials, pairings, catalog, and history bytes plus protected
ownership/modes, and verifies the transaction manifest links an exact rollback
copy of the original legacy configuration. On activation failure it captures the
typed helper response, activation and startup journals, current-link state,
systemctl properties/status, and bounded service journal output before the next
fixture reset. It checks repeat/lost-reply after staged-file removal; wrong SSH
account; wrong signed v1 baseline/signer; target/release,
length/owner/mode/symlink/hardlink and pending-release negatives; retained
failed-copy evidence remains byte-identical across a later pre-existing-v2
rejection; unsupported NOREPLACE and destination collision/no-overwrite;
before/after durable write, fsync, publication, replacement, replacement
receipt-link, and NOREPLACE interruptions; all post-NOREPLACE `promoted` and
`committed` journal write/fsync/replace/receipt boundaries; interrupted recovery,
repeated recovery, guarded-stage acceptance of retained evidence; bounded
lock-holder cleanup; and protected-state hashes.

It is not runnable in the coding sandbox because Docker, root/systemd, and
ARM64 systemd fixture capability are unavailable here. Passing it is Linux
fixture evidence only, not VM or physical iPad acceptance.
