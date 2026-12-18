const { getStreamsForSite } = require("./siteProvider");
const BASE_URL = process.env.HICINE_URL || "https://hicine.com";
module.exports = {
  getStreams: (details) => getStreamsForSite({ ...details, name: "HiCine", baseUrl: BASE_URL, mode: "html" })
};
