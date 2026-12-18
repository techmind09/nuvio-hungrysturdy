const { getStreamsForSite } = require("./siteProvider");
const BASE_URL = process.env.UHDMOVIES_URL || "https://uhdmovies.my";
module.exports = {
  getStreams: (details) => getStreamsForSite({ ...details, name: "UHDMovies", baseUrl: BASE_URL, mode: "html" })
};
