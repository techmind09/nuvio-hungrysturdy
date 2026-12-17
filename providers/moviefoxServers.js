// Aggregate server definitions so the resolver only imports one registry.
const { ANIVORTEX_SERVERS } = require("./anivortex");
const { MOVIEBOX_SERVERS } = require("./movieboxServers");
const { JUSTPLAY_SERVERS } = require("./justplayServers");

const MOVIEFOX_SERVERS = [
  ...JUSTPLAY_SERVERS,
  ...MOVIEBOX_SERVERS,
  ...ANIVORTEX_SERVERS
];

// The stream API calls these helpers for IMDb and TMDB IDs. Preserve the
// supplied metadata even when no external TMDB lookup is configured.
async function resolveTmdbInfo({ imdbId = "", tmdbId = "", title = "", year = "" } = {}) {
  return { imdbId, tmdbId, title, year };
}

// justplay.js owns the actual site search and extractor work. Load it here
// only when called to avoid a circular import while the registry initializes.
async function getStreams(details) {
  if (!details?.title) return [];
  return require("./justplay").getStreams(details);
}

module.exports = { MOVIEFOX_SERVERS, resolveTmdbInfo, getStreams };
