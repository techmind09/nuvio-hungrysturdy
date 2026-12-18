// Unified MovieFox Server Aggregator — zero missing servers, zero duplicate hits.
const justplay = require("./justplay");
const { JUSTPLAY_SERVERS } = require("./justplayServers");
const { MOVIEBOX_SERVERS } = require("./movieboxServers");
const { ANIVORTEX_SERVERS, getStreams: getAniVortexStreams } = require("./anivortex");
const themoviesflix = require("./themoviesflix");
const multimovies = require("./multimovies");
const hicine = require("./hicine");
const play4uProvider = require("./play4uProvider");
const netnaija = require("./netnaija");
const streamhubone = require("./streamhubone");
const streamplay = require("./streamplay");

const MOVIEFOX_SERVERS = [
  ...JUSTPLAY_SERVERS,
  ...MOVIEBOX_SERVERS,
  ...ANIVORTEX_SERVERS,
  ["TheMoviesFlix IN", process.env.THEMOVIESFLIX_URL || "https://themoviesflix.in", "html"],
  ["Multimovies WTF", process.env.MULTIMOVIES_URL || "https://multimovies.wtf", "html"],
  ["HiCine", process.env.HICINE_URL || "https://hicine.com", "html"],
  ["Play4u Site", process.env.PLAY4U_SITE_URL || "https://play4u.org", "html"],
  ["NetNaija", process.env.NETNAIJA_URL || "https://netnaija.film", "html"],
  ...(process.env.STREAMHUBONE_URL ? [["StreamHubOne", process.env.STREAMHUBONE_URL, "html"]] : []),
  ...(process.env.STREAMPLAY_URL ? [["StreamPlay", process.env.STREAMPLAY_URL, "api"]] : [])
];

async function resolveTmdbInfo({ imdbId = "", tmdbId = "", title = "", year = "" } = {}) {
  return { imdbId, tmdbId, title, year };
}

function listConfiguredServers() {
  return {
    nativeApis: ["MovieBox (Signed Mobile API)", "NetNaijaBox (H5/Mobile + Live Sports)", "Play4u (API + Unseal)", "Sflix (Nuxt + H5)", "Indian Live TV", ...(process.env.PENGU_MANIFEST_URL ? ["PenguPlay"] : [])],
    siteAndExtraServers: MOVIEFOX_SERVERS.map(([name, url, mode]) => ({ name, url, mode }))
  };
}

async function getStreams(details) {
  if (!details?.title) return [];

  // justplay.getStreams already runs ALL 19 JUSTPLAY_SERVERS + 5 MOVIEBOX_SERVERS concurrently.
  // Add all remaining distinct servers in parallel so nothing is missed and nothing is duplicated.
  const tasks = [
    justplay.getStreams(details),
    themoviesflix.getStreams(details),
    multimovies.getStreams(details),
    hicine.getStreams(details),
    play4uProvider.getStreams(details),
    netnaija.getStreams(details),
    getAniVortexStreams(details),
    streamhubone.getStreams(details),
    streamplay.getStreams(details)
  ];

  const batches = await Promise.all(tasks.map((p) => Promise.resolve(p).catch(() => [])));
  const seen = new Set();
  return batches.flat().filter((stream) => stream?.url && !seen.has(stream.url) && seen.add(stream.url));
}

module.exports = { MOVIEFOX_SERVERS, resolveTmdbInfo, getStreams, listConfiguredServers };
