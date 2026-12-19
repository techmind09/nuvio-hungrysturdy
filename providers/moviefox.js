/* MovieFox for Nuvio. The hosted resolver supplies Sflix streams. */
var MOVIEFOX_HOST = "https://repo-ten-dusky-76.vercel.app";

function getStreams(tmdbId, mediaType, season, episode) {
  var id = String(tmdbId || "").trim();
  if (!/^(?:\d+|tt\d+)$/.test(id)) return Promise.resolve([]);
  var type = mediaType === "tv" || mediaType === "series" ? "series" : "movie";
  var url = MOVIEFOX_HOST + "/resolve?id=" + encodeURIComponent(id) +
    "&type=" + type + "&season=" + (Number(season) || 1) +
    "&episode=" + (Number(episode) || 1);
  return fetch(url).then(function (res) {
    return res.ok ? res.json() : { streams: [] };
  }).then(function (data) {
    return Array.isArray(data.streams) ? data.streams : [];
  }).catch(function () { return []; });
}

if (typeof module !== "undefined" && module.exports) module.exports = { getStreams: getStreams };
if (typeof globalThis !== "undefined") globalThis.getStreams = getStreams;
