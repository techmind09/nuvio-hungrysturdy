// Central MovieFox registry. Each resolver family is kept separate because its
// protocol and authentication are different.
const { ANIVORTEX_SERVERS } = require("./anivortex");
const { MOVIEBOX_SERVERS } = require("./movieboxServers");
const { JUSTPLAY_SERVERS } = require("./justplayServers");
const MOVIEFOX_SERVERS = [...JUSTPLAY_SERVERS, ...MOVIEBOX_SERVERS, ...ANIVORTEX_SERVERS];
async function resolveTmdbInfo({imdbId="",tmdbId="",title="",year=""}={}) { return {imdbId,tmdbId,title,year}; }
async function getStreams(details) {
  if (!details || !details.title) return [];
  const [justplay, moviebox] = await Promise.all([
    require("./justplay").getStreams(details).catch(()=>[]),
    require("./moviebox").getStreams(details).catch(()=>[])
  ]);
  return [...justplay, ...moviebox];
}
module.exports={MOVIEFOX_SERVERS,resolveTmdbInfo,getStreams};
