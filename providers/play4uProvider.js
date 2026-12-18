const { getStreamsForSite } = require("./siteProvider");
const BASE_URL = process.env.PLAY4U_SITE_URL || "https://play4u.org";
module.exports = {
  getStreams: (details) => getStreamsForSite({ ...details, name: "Play4u Site", baseUrl: BASE_URL, mode: "html" })
};
