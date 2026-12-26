# Pi5 Docker production packaging and cutover boundary

This is a packaging/admission runbook, **not** authorization to change a Pi5.
The native Caddy/Tailscale listener, certificates, packet policy, mounts, timers,
and native rollback checkpoint remain host owners. Docker supplies only the API
and public-web processes on a private host-network engine; it never receives
the Docker socket, host D-Bus, devices, capabilities, a service-manager mount,
or an ability to change firewall/NAT/forwarding policy.

## Fixed image, release, and mount contract

Build only from a reviewed ARM64 named `sonuvi-release` context. Both roles run
`verify-current-release.mjs` against the signed `/app` inventory before launch;
`/app` is root-owned and read-only. Do **not** copy runtime code from a checkout
over `/app`. If a Docker launcher/adapter changed, make a new private release
from this resulting source and use that release as the named build context.

Docker admission has a separate, root-created
`SONUVI_HOST_DOCKER_ACTIVATION_STATE` mounted at
`/var/lib/sonuvi/docker-activation/release-activation-state.json`. It proves
only that staged Docker release; it must not replace
`/var/lib/sonuvi/checkpoints/release-activation-state.json`, native `current`,
or any native rollback record. Create it atomically only after the release ID,
artifact verifier, and all Docker-only input paths have been checked.

The API gets the existing config directory, which already contains the
administrator verifier. Do not add individual administrator identity, signing,
or verifier binds. Do not bind `local-tls.json`: it is inside that config
directory and the source rotates it by atomic replacement. The API gets only
its required scoped SSH roots, API secret projection, music/state/cache/logs,
the Docker-local activation proof, and the writable
`protected/integrations/lastfm` directory. For live `v1` display switching,
`SONUVI_HOST_MOODE_DISPLAY_SSH_ROOT` is required and must name the existing,
dedicated `protected/display-ssh` directory only. It contains the display-only
restricted identity (`display_ed25519`) and pinned `known_hosts`; it is mounted
read-only at `/var/lib/sonuvi/protected/display-ssh` for **sonuvi-api** only.
The directory and its two files must be readable by the container service
identity (UID 994, GID 980) without making any parent broadly readable.
It must not point at `protected/`, the legacy `protected/ssh` directory, or any
web-role source. Set these exact API variables:

- `SONUVI_CONTROLLER_WEB_ORIGIN` to the existing HTTPS browser origin;
- `SONUVI_MOODE_DISPLAY_PROTOCOL` to the reviewed display protocol;
- `LASTFM_ENV_FILE=/var/lib/sonuvi/protected/integrations/lastfm/credentials.env`.

Prepare that Last.fm directory for the container service UID without broadening
the protected root. The API state contract verifies real browser ownership via
`config/administrator-verifier.json`, not a duplicate administrator authority
bind. The API does not receive moOde-state or Peppy ingest token files.

The web role mounts config read-only, mounts the normal data root writable (as
native does), and receives the two token files read-only at
`/var/lib/sonuvi/protected/moode-state-token` and
`/var/lib/sonuvi/protected/peppy-ingest-token`. Do not use a browser-local
submount, a root CA mount, or a broad `protected/` mount.

The API projection unit creates and preserves its own `/run/sonuvi-api`
runtime directory at boot/restart, then atomically replaces
`/run/sonuvi-api/now-playing.json` as `root:980`, mode `0440`. Its tracked
`docker-api-projection.allowlist` includes only `MOBILE_API_ENABLED`,
`MOBILE_API_SECRET`, `MOBILE_TRACK_ID_SECRET`, `TRACK_KEY`, and
`SONUVI_RESTART_PROXY_TOKEN`; it rejects loader/path variables.
Use two root-only input files: `now-playing.env` for projected API values and
`restart-proxy.env` containing only the restart proxy token. The latter is read
by the host proxy; optional native `/etc/now-playing/apns-provider.env` and
`runtime-paths.env` use `ReadOnlyPaths=-...`, matching their optional
EnvironmentFile semantics so a native install where either is absent does not
fail projection; required protected inputs remain non-optional. The projection unit may read both files to project only its
allowlisted capability. Never shell-source either file.

## Private engine and ordered single-writer lifecycle

Install these root-owned files outside the image:

- `sonuvi-docker-private-engine.service` from
  `ops/systemd/sonuvi-docker-private-engine.service.template`;
- `sonuvi-docker-private-runtime-namespace.service` from
  `ops/systemd/sonuvi-docker-private-runtime-namespace.service.template`;
- `sonuvi-docker-restart.socket`, API, web, projection, proxy, and Avahi units
  from their templates;
- the root-owned executable `/opt/sonuvi/docker-production/production-private-runtime-namespace`;
- the root-owned executable `/opt/sonuvi/docker-production/production-private-containerd`
  and its `sonuvi-docker-private-containerd.service` unit;
- the root-owned executable `/opt/sonuvi/docker-production/production-private-engine`;
- the root-owned private CLI executable
  `/opt/sonuvi/docker-production/private-docker-cli`;
- `production-compose-supervisor.mjs`, `production-pair-recovery`,
  `production-native-conflict-check`, both private JSON/TOML configs, and the
  tracked `docker-api-projection.allowlist`.

The deployment copies those tracked artifacts to `/opt/sonuvi/docker-production`
as `root:root` (helpers `0555`, configs/allowlist `0444`). No unit expands an
engine/CLI executable from an EnvironmentFile.

The engine wrapper is a required reviewed installation artifact, not
`/usr/bin/dockerd`. It starts the separately supervised private `containerd`
first, then executes only the staged binaries below `/opt/sonuvi/docker-production/runtime`:
`usr/bin/containerd`, `usr/bin/containerd-shim-runc-v2`, `usr/bin/runc`,
`usr/bin/dockerd`, `usr/bin/docker`, and extracted Debian
`usr/libexec/docker/cli-plugins/docker-compose`. A root-owned `0444`
`runtime.sha256` manifest must verify those exact files before any wrapper runs;
create it from the reviewed extracted ARM64 Debian payload (the tracked
`ops/docker/private-runtime.sha256.example` is schema only, never an install
file).

The engine has independent containerd/engine data roots, runtime state,
containerd socket, Docker socket and pidfile under only
`/var/lib/sonuvi/private-docker` and `/run/sonuvi-private-docker`. A third,
root-only `sonuvi-docker-private-runtime-namespace.service` holds the one
hardened mount namespace shared by containerd and dockerd. The two runtime
units bind to it and explicitly enter its PID-validated mount namespace before
executing their unchanged wrappers. The anchor signals readiness only after
writing and checking its root-only PID file. The containerd unit supplies
ambient CAP_SETUID for the non-root OCI user transition and retains
NoNewPrivileges; neither Compose role gains a capability. This makes the private overlay mounts
visible to both runtime processes without propagating them to the host; do not
replace this with `JoinsNamespaceOf`, which is not relied upon for mount
namespace sharing. The anchor alone owns `/run/sonuvi-private-docker` so
stopping either daemon does not remove its PID file or the other daemon's
runtime state. If the namespace anchor or containerd disappears, `BindsTo=`
stops the dependent runtime process before systemd's existing restart/failure
handling can recreate it. It rejects
alternate arguments and endpoints and executes with exactly the endpoint and
containment contract. `private-dockerd.json` is intentionally `{}`: the six
network/isolation settings below have **one source only**, the dockerd argv, so
Docker 26 cannot reject a duplicate JSON/flag option:

```
--host=unix:///run/sonuvi-private-docker/docker.sock
--containerd=/run/sonuvi-private-docker/containerd/containerd.sock
--bridge=none --iptables=false --ip-forward=false
--ip-masq=false --userland-proxy=false --live-restore=false
```

It supplies an explicit private `--config-file`, so neither `/etc/docker/daemon.json`
nor a distribution socket/config participates. Before every engine start the
unit runs `production-private-engine --validate`; that invokes the **staged
dockerd binary** with `--validate` and the full reviewed argv, then exits before
any daemon/socket/container work. It is not a JSON-only check. `--ip-forward=false` is defense
in depth, not permission to alter host routing: bridge, iptables, masquerade and
userland proxy all remain disabled and no firewall/forwarding command is run.
Docker and the separately supervised containerd both need delegated cgroups
and mount/namespace operations for the private overlay snapshotter and OCI
shim. Both units therefore use `Delegate=yes`, unlimited task accounting, and
`ProtectControlGroups=false`. The shared anchor retains `ProtectSystem=strict`
with writable paths for the two private runtime roots and only the existing
writable Compose sources: config, data, cache, logs, Last.fm, and Podcasts.
Use those canonical production paths for these binds. The anchor waits for
both music mounts before admitting the runtime; the general music and protected
trees are not writable. Their
wrappers clear loader/shell/Node injection variables and units use
`UnsetEnvironment=` for the same names; no broad mount, host PATH fallback, or
loader override is added. Its `ExecStartPost` proves `version` through the exact private socket
before dependency readiness. The containerd wrapper verifies the staged shim and runc too, then launches
containerd with `PATH` set only to the staged runtime directory. Containerd's
v2 shim lookup and the shim's runc lookup therefore cannot fall back to the
Pi's PATH; all top-level daemon/client executions use absolute staged paths.
The CLI wrapper rejects a nonmatching `DOCKER_HOST`
or any Docker context and directly invokes only the staged client or extracted
Compose plugin—there is no stock-client/plugin fallback.

The systemd graph is intentionally ordered:

1. private engine is ready;
2. root API projection succeeds;
3. restart socket activation creates the stable socket inode;
4. API is force-recreated and `compose up --wait` proves its health check;
5. web is force-recreated and proves its health check;
6. only then may host-only Avahi start.

API and web are long-lived `Type=notify` supervisors, not detached oneshots. Each
uses `up --detach --wait --wait-timeout 90 --no-deps --force-recreate`, then
polls its exact Compose health. A dead/unhealthy role is stopped and fails its
unit; the fixed-scope pair-recovery helper stops any candidate survivor and
starts API before web. It never controls native services. `--force-recreate` is
intentional; do not restore `--no-recreate`, which could retain a stale mount or
projection. API admission requires the music and Podcasts mounts and explicitly
fails while either native listener owner remains active; it never stops them.
The Docker socket unit has `RemoveOnStop=false`; its root:980 `0660` inode stays
valid through proxy restarts. The API binds only that socket file read-only and
can only connect to it.

The proxy accepts only empty authenticated `POST /v1/restart` and invokes the
fixed API/web pair with `systemctl --no-block`. It claims its in-process
admission gate before awaiting either readiness check, then holds it after
acceptance, so truly concurrent repeats cannot queue another pair transaction. It has no generic unit argument, shell,
D-Bus, or Docker endpoint.

### Real-Pi disposable fixture procedure (required before cutover)

Do this only on the manager-approved Pi fixture and only with a reviewed ARM64
fixture image/release. It is deliberately namespace-local: it creates no native
unit, state, listener, production port, or production-data change. Do not point
any fixture input at `/opt/sonuvi`,
`/var/lib/sonuvi`, a live release, or protected material.

```sh
# Outside the fixture namespace: stage only disposable copies and extracted,
# digest-reviewed ARM64 runtime binaries. These commands do not start Docker.
export FIXTURE=/var/tmp/sonuvi-docker-fixture-$(date +%s)
sudo install -d -o root -g root -m 0700 "$FIXTURE"/{stage,state,run,config,data,cache,logs,music,protected/ssh,protected/display-ssh,protected/metadata-ssh,protected/integrations/lastfm,docker-activation,projection}
sudo install -d -o root -g root -m 0755 "$FIXTURE/root/etc/systemd/system"
sudo install -m 0555 docker/production-private-runtime-namespace docker/production-private-containerd docker/production-private-engine docker/production-compose-supervisor.mjs docker/production-pair-recovery "$FIXTURE/stage/"
sudo install -m 0555 docker/production-private-docker-cli "$FIXTURE/stage/private-docker-cli"
sudo install -m 0444 docker/private-{containerd.toml,dockerd.json} compose.production.yaml "$FIXTURE/stage/"
sudo cp ops/systemd/sonuvi-docker-*.service.template "$FIXTURE/root/etc/systemd/system/"
# Copy the reviewed extracted ARM64 runtime to $FIXTURE/stage/runtime, then
# generate the manifest from exactly the six staged runtime payloads.
sudo sh -ceu 'cd "$1/stage/runtime"; sha256sum usr/bin/dockerd usr/bin/containerd usr/bin/containerd-shim-runc-v2 usr/bin/runc usr/bin/docker usr/libexec/docker/cli-plugins/docker-compose > ../runtime.sha256' sh "$FIXTURE"
sudo chown -R root:root "$FIXTURE/stage"
sudo chmod 0444 "$FIXTURE/stage/runtime.sha256"
# Compose bind sources retain their host modes: make only the fixture display
# directory readable by the unprivileged API UID, then add synthetic inputs.
sudo install -d -o 994 -g 980 -m 0700 "$FIXTURE/protected/display-ssh"
```

Run the exact staged binary validation only after making the staging root
visible inside the unshared mount namespace below; it must print a successful
validation result and exit without leaving a socket. The manager must set
`SONUVI_PRODUCTION_IMAGE` to the
reviewed fixture image plus every `SONUVI_HOST_*` source in `cutover.env` to a
path below `$FIXTURE`. In particular,
`SONUVI_HOST_MOODE_DISPLAY_SSH_ROOT=$FIXTURE/protected/display-ssh` is required
for the canonical Compose render. Populate it only with disposable synthetic
`display_ed25519` and `known_hosts` fixture inputs; never copy a live display
identity, host pin, or moOde address, and do not invoke a display mutation from
the fixture. A practical shell skeleton is:

```sh
sudo env FIXTURE="$FIXTURE" unshare --mount --net --pid --fork --mount-proc /bin/bash -ceu '
  mount --make-rprivate /
  mount -t tmpfs tmpfs /opt; mkdir -p /opt/sonuvi/docker-production
  mount --bind "$FIXTURE/stage" /opt/sonuvi/docker-production
  # This is a private mount; it overlays only the fixture's cutover file.
  mount -t tmpfs tmpfs /etc/sonuvi; touch /etc/sonuvi/docker-cutover.env
  mount --bind "$FIXTURE/cutover.env" /etc/sonuvi/docker-cutover.env
  /opt/sonuvi/docker-production/production-private-engine --validate
  mount -t tmpfs tmpfs /var/lib; mkdir -p /var/lib/sonuvi/private-docker
  mount --bind "$FIXTURE/state" /var/lib/sonuvi/private-docker
  mount -t tmpfs tmpfs /run; mkdir -p /run/sonuvi-private-docker
  mount --bind "$FIXTURE/run" /run/sonuvi-private-docker
  /opt/sonuvi/docker-production/production-private-containerd & cpid=$!
  until test -S /run/sonuvi-private-docker/containerd/containerd.sock; do sleep 1; done
  /opt/sonuvi/docker-production/production-private-engine --host=unix:///run/sonuvi-private-docker/docker.sock --bridge=none --iptables=false --ip-forward=false --ip-masq=false --userland-proxy=false --live-restore=false & dpid=$!
  until DOCKER_HOST=unix:///run/sonuvi-private-docker/docker.sock DOCKER_CONTEXT= /opt/sonuvi/docker-production/production-private-docker-cli version; do sleep 1; done
  # With fixture-only cutover.env and fixture-only bind sources, exercise exact Compose admission:
  /usr/bin/node /opt/sonuvi/docker-production/production-compose-supervisor.mjs sonuvi-api & apid=$!
  # Wait for API health before starting the web supervisor, exactly as the units do.
  sleep 20
  /usr/bin/node /opt/sonuvi/docker-production/production-compose-supervisor.mjs sonuvi-web & webpid=$!
  sleep 20
  /opt/sonuvi/docker-production/private-docker-cli compose --env-file /etc/sonuvi/docker-cutover.env -f /opt/sonuvi/docker-production/compose.production.yaml kill sonuvi-api
  wait "$apid" || true
  # The separate fixture systemd harness observes ordered web/API recovery; this private PID namespace cannot control host systemd.
  kill "$webpid" 2>/dev/null || true
  kill "$dpid" "$cpid"; wait || true
'
```

The shown namespace has a private network, so host-network Compose cannot bind
host ports. Before the functional run, render/copy the templates only under
`$FIXTURE/root` and use `systemd-analyze verify --root="$FIXTURE/root"` on the
fixture copies; do not install/enable them under `/etc/systemd/system`. The
fixture unit harness must prove: API cannot precede containerd/engine,
projection/socket/mount failure blocks API, web cannot precede API health,
settings restart retires/restarts Avahi (`PartOf=`), a killed role is recovered
web-stop → API-stop → API-start → web-start, and engine loss performs **no**
native rollback or recovery while a writer could survive. Record `compose ps`,
listener/cgroup state in the private namespace, image digest, and all command
exit codes; remove only `$FIXTURE` after review. This repository's Node test
covers the static unit/wrapper and Unix-socket proxy races, but not Pi Docker
acceptance.

## Native rollback and Avahi

Keep native Caddy/Tailscale listener/certificate/source parity unchanged. Stop
the native process pair only in a separately authorized cutover window. On any
failed Docker admission or health check: stop Docker API/web, remove only the
Docker-local activation proof and generated projection, then restore the
recorded native pair and Caddy gate. Never modify native checkpoint/current,
packet policy, or mount ownership during Docker rollback.

Install `production-avahi-entrypoint.mjs` as a root-owned host helper, not in
an image. It mirrors the signed source LAN contract: the same derived hostname,
`8443` port, `_sonuvi._tcp` service name, TXT keys (`url`, `browserUrl`,
`serverId`), private IPv4/interface exclusions, and local-TLS validity checks.
It reads the config directory (not a single replaceable TLS file), starts only
after live Docker API/web, conflicts with native API/web units to avoid duplicate
advertisements, retires children on stop, and stays alive to retry when Avahi
children are absent. Discovery failure is fail-closed for discovery only; never
widen mounts or grant host control to recover it.
