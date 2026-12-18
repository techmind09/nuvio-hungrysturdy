// Unified MovieFox Server Aggregator — streaming push architecture so zero slow servers block fast ones.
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
    nativeApis: [
      "MovieBox (Signed Mobile API)",
      "NetNaijaBox (H5/Mobile + Live Sports)",
      "Play4u (API + Unseal)",
      "Sflix (Nuxt + H5)",
      "Indian Live TV",
      ...(process.env.PENGU_MANIFEST_URL ? ["PenguPlay"] : [])
    ],
    siteAndExtraServers: MOVIEFOX_SERVERS.map(([name, url, mode]) => ({ name, url, mode }))
  };
}

function getAllTasks(details) {
  if (!details?.title) return [];
  return [
    ...justplay.getServerTasks(details),
    { name: "TheMoviesFlix IN", run: () => themoviesflix.getStreams(details).catch(() => []) },
    { name: "Multimovies WTF", run: () => multimovies.getStreams(details).catch(() => []) },
    { name: "HiCine", run: () => hicine.getStreams(details).catch(() => []) },
    { name: "Play4u Site", run: () => play4uProvider.getStreams(details).catch(() => []) },
    { name: "NetNaija", run: () => netnaija.getStreams(details).catch(() => []) },
    { name: "AniVortex", run: () => getAniVortexStreams(details).catch(() => []) },
    ...(process.env.STREAMHUBONE_URL ? [{ name: "StreamHubOne", run: () => streamhubone.getStreams(details).catch(() => []) }] : []),
    ...(process.env.STREAMPLAY_URL ? [{ name: "StreamPlay", run: () => streamplay.getStreams(details).catch(() => []) }] : [])
  ];
}

async function getStreams(details, onFound) {
  if (!details?.title) return [];
  const tasks = getAllTasks(details);
  const all = [];
  await Promise.all(
    tasks.map((t) =>
      t.run().then((rows) => {
        if (Array.isArray(rows) && rows.length) {
          all.push(...rows);
          if (typeof onFound === "function") onFound(rows, t.name);
        }
      })
    )
  );
  const seen = new Set();
  return all.filter((stream) => stream?.url && !seen.has(stream.url) && seen.add(stream.url));
}

module.exports = { MOVIEFOX_SERVERS, resolveTmdbInfo, getAllTasks, getStreams, listConfiguredServers };

