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

// Run the site resolvers and MovieBox's signed mobile API independently.
// Load JustPlay lazily to avoid a circular import with the server registry.
async function getStreams(details) {
  if (!details?.title) return [];
  const results = await Promise.allSettled([
    require("./justplay").getStreams(details),
    require("./moviebox").getStreams(details)
  ]);
  return results.flatMap(result => result.status === "fulfilled" && Array.isArray(result.value) ? result.value : []);
}

module.exports = { MOVIEFOX_SERVERS, resolveTmdbInfo, getStreams };
