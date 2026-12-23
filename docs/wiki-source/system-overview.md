# Sonuvi Server system overview

> **Qobuz/PiBuZ retired (2026-12-23).** Server no longer provides Qobuz/PiBuZ setup, discovery/status, playback observation/control, queue, artwork, or account features. Legacy settings and stored records are retained but inert. Any Qobuz/PiBuZ route, identifier, topology, or test mentioned below is historical evidence, not a supported offer. Generic UPnP/OpenHome remains supported independently.


Sonuvi Server supplies the shared local catalog, metadata/artwork, authorized
music delivery, playback normalization, queue tools, web controllers/displays,
pairing and physical integration layer within Sonuvi. moOde/MPD remains a core
Home engine; native Apple players and network renderers own other sessions; PiBuZ is retired.

The source-backed [architecture](architecture.md) is the structural reference.
Use [capabilities](platform-capabilities.md) for ownership/status,
[integrations](integrations.md) for external boundaries,
[audio policy](audio-quality-transcoding.md) for provenance/conversion, and
[deployment/storage](deployment-storage.md) for runtime assumptions.

This overview supersedes earlier summaries derived from a DeepWiki snapshot;
repository implementation, not generated indexing, is the authority.
