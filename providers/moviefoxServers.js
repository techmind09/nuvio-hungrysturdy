// Aggregate server definitions so the resolver only imports one registry.
const { ANIVORTEX_SERVERS } = require("./anivortex");
const { MOVIEBOX_SERVERS } = require("./movieboxServers");
const { JUSTPLAY_SERVERS } = require("./justplayServers");

const MOVIEFOX_SERVERS = [
  ...JUSTPLAY_SERVERS,
  ...MOVIEBOX_SERVERS,
  ...ANIVORTEX_SERVERS
];

module.exports = { MOVIEFOX_SERVERS };
