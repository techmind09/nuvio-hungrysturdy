const { getStreamsForSite } = require("./siteProvider");
const BASE_URL = process.env.THEMOVIESFLIX_URL || "https://themoviesflix.in";
module.exports = {
  getStreams: (details) => getStreamsForSite({ ...details, name: "TheMoviesFlix", baseUrl: BASE_URL, mode: "html" })
};
