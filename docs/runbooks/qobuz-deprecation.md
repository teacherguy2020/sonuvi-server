# Qobuz/PiBuZ retirement note

Qobuz/PiBuZ integration was retired on 2026-12-23 after API access was denied.
Server does not provide provider setup, discovery, status, playback observation
or control, queue, artwork, account, or release features.

Existing settings and stored records are retained on disk as inert compatibility
data. They are not interpreted as an active account or playback source.
Historical compatibility endpoints return `QOBUZ_DEPRECATED`; they do not
contact a provider or accept credentials.

Generic UPnP/OpenHome and moOde/MPD maintenance remain independent and
supported according to their current documentation.

## Historical security provenance

The repository retains former moOde provider patch, permission-drop-in, and
redaction-test artifacts as historical security evidence. They are not a
current setup, upgrade, cache-maintenance, or deployment procedure. Do not
reapply or operate those artifacts as part of current moOde maintenance.
