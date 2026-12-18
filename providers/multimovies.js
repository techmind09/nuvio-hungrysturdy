const { getStreamsForSite } = require("./siteProvider");
const BASE_URL = process.env.MULTIMOVIES_URL || "https://multimovies.wtf";
module.exports = {
  getStreams: (details) => getStreamsForSite({ ...details, name: "Multimovies", baseUrl: BASE_URL, mode: "html" })
};
