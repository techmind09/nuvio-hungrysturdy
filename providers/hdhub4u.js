const { getStreamsForSite } = require("./siteProvider");
const BASE_URL = process.env.HDHUB4U_URL || "https://new17.hdhub4u.cl";
module.exports = {
  getStreams: (details) => getStreamsForSite({ ...details, name: "HDHub4u", baseUrl: BASE_URL, mode: "html" })
};
