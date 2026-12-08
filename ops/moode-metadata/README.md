# Restricted moOde FLAC metadata transport

This is an installation template, not an installer.  The manager must generate a new dedicated `metadata_ed25519` key and pin the verified moOde host key in `SONUVI_SECRETS_ROOT/metadata-ssh/known_hosts`; do not reuse the display key or alter global SSH trust.

1. Install `moode-metadata-helper.py` as `root:root`, mode `0755`, at `/usr/local/lib/sonuvi/moode-metadata-helper.py`.
2. Install `sonuvi-metadata-dispatcher` as `root:root`, mode `0755`, and set it as the `command=` forced command on a new, dedicated moOde account key. Also add `no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty,no-user-rc` to that key's `authorized_keys` options.
3. Install the exact one-command sudoers rule (root-owned, mode `0440`). Do not grant the normal `moode` account, the server account, or the display identity broad sudo/SSH access.
4. Set `SONUVI_MOODE_METADATA_PROTOCOL=v1`. The application uses only the dedicated identity/known-hosts files below `SONUVI_SECRETS_ROOT/metadata-ssh` and sends a bounded JSON line on stdin.
5. Probe read-only first with the dedicated identity only (never the display key): `printf '%s\n' '{"contract":"sonuvi.moode-metadata.v1","operation":"read-all","file":"Known Album/01.flac"}' | ssh -T -F /dev/null -o BatchMode=yes -o IdentitiesOnly=yes -o IdentityAgent=none -o StrictHostKeyChecking=yes -o UserKnownHostsFile=PATH/known_hosts -o GlobalKnownHostsFile=/dev/null -i PATH/metadata_ed25519 metadata-account@verified-host sonuvi-metadata-v1`. A successful probe returns a verified JSON tag readback; an SSH connection alone is not proof of metadata access.

Rollback: unset `SONUVI_MOODE_METADATA_PROTOCOL`, remove only the dedicated key/forced-command entry and this exact sudoers entry, then remove the helper/dispatcher. Leave the existing display key and its trust configuration unchanged. The helper restores the prior named-tag values when a write/readback check fails; it never accepts a remote shell command, argv, root, or arbitrary path from the request.
