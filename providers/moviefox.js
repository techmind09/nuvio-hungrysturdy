/* Nuvio-compatible MovieFox bridge. */
const HOST = "https://repo-ten-dusky-76.vercel.app";
function getStreams(tmdbId, mediaType, season, episode) {
  const type = mediaType === "tv" || mediaType === "series" ? "series" : "movie";
  let id = String(tmdbId || "").trim();
  if (!id) return Promise.resolve([]);
  if (/^\d+$/.test(id)) id = "tmdb:" + type + ":" + id;
  if (type === "series" && season && episode) id += ":" + Number(season) + ":" + Number(episode);
  return fetch(HOST + "/stream/" + type + "/" + encodeURIComponent(id) + ".json")
    .then(function (res) { return res.ok ? res.json() : { streams: [] }; })
    .then(function (data) { return Array.isArray(data.streams) ? data.streams : []; })
    .catch(function () { return []; });
}
if (typeof module !== "undefined" && module.exports) module.exports = { getStreams: getStreams };
else if (typeof globalThis !== "undefined") globalThis.getStreams = getStreams;
