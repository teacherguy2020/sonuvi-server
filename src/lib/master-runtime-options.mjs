// Advanced ordinary integration tuning remains visible/editable in its plugin.
// Values absent from the master use code defaults, never inherited env overlays.
// Credentials, executable paths, auth/TLS and deployment state are not options.
export const pluginRuntimeOptions = Object.freeze({
  lastfm:['ENDLESS_VIBE_POLL_MS','ENDLESS_VIBE_RETRY_MS','VIBE_INDEX_MAX_AGE_MS'],
  artwork:['ANIMATED_ART_H264_MAX_BYTES','ANIMATED_ART_H264_MAX_FILES','DEEP_TAG_CACHE_MAX','DEEP_TAG_CACHE_TTL_MS','MUSICBRAINZ_USER_AGENT'],
  radio:['RADIO_META_EVAL_ENABLED','RADIO_META_EVAL_MIN_INTERVAL_MS','RADIO_META_HOLDBACK_ENABLED','RADIO_META_HOLDBACK_MS','RADIO_META_HOLDBACK_MS_NORMAL','RADIO_META_HOLDBACK_MS_WFMT','RADIO_META_NEW_STREAM_RESET_DELTA_S'],
  podcasts:['PODCAST_LIMIT','PODCAST_RSS_URL'],
  upnp:['UPNP_DISCOVERY_COOLDOWN_MS','UPNP_DISCOVERY_INTERFACES','UPNP_DISCOVERY_TIMEOUT_MS','UPNP_GAPLESS_ENABLED','UPNP_GAPLESS_PREPARE_LEAD_SECONDS','UPNP_HTTP_TIMEOUT_MS','UPNP_MAX_SOAP_BYTES','UPNP_MAX_XML_BYTES','UPNP_MOODE_RENDERER_HOST','UPNP_QUEUE_POLL_MS','UPNP_STARTUP_POLL_INTERVAL_MS','UPNP_STARTUP_SETTLE_MS','UPNP_STARTUP_URI_READY_TIMEOUT_MS'],
  playback:['LISTENING_HISTORY_POLL_MS'],
});
export const ordinaryRuntimeOptionNames=Object.freeze(Object.values(pluginRuntimeOptions).flat());
