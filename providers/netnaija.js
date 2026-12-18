const { getStreamsForSite } = require("./siteProvider");
const BASE_URL = process.env.NETNAIJA_URL || "https://netnaija.film";
module.exports = {
  getStreams: (details) => getStreamsForSite({ ...details, name: "NetNaija", baseUrl: BASE_URL, mode: "html" })
};
