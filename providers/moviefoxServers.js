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

// The stream handler schedules MovieBox separately so slow site resolvers
// cannot delay its results. Load JustPlay lazily to avoid a circular import.
async function getStreams(details) {
  if (!details?.title) return [];
  return require("./justplay").getStreams(details);
}

module.exports = { MOVIEFOX_SERVERS, resolveTmdbInfo, getStreams };
