const { getStreamsForSite } = require("./siteProvider");
const BASE_URL = process.env.STREAMHUBONE_URL || "";
module.exports = {
  getStreams: (details) => (BASE_URL ? getStreamsForSite({ ...details, name: "StreamHubOne", baseUrl: BASE_URL, mode: "html" }) : Promise.resolve([]))
};
