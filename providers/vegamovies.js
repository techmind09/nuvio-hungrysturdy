const { getStreamsForSite } = require("./siteProvider");
const HOSTS = [
  { url: process.env.VEGAMOVIES_URL || "https://vegamovies.lease", mode: "json" },
  { url: "https://vegamovies.latino", mode: "html" }
];
module.exports = {
  getStreams: (details) =>
    Promise.all(
      HOSTS.map((h) => getStreamsForSite({ ...details, name: "VegaMovies", baseUrl: h.url, mode: h.mode }).catch(() => []))
    ).then((rows) => rows.flat())
};
