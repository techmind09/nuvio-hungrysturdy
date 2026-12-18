const axios = require("axios");

function streamBase() {
  const configured = process.env.PENGU_MANIFEST_URL;
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if (url.protocol !== "https:" || url.hostname !== "pengu.uk" || !url.pathname.endsWith("/manifest.json")) return null;
    return url.href.slice(0, -"/manifest.json".length);
  } catch (_) {
    return null;
  }
}

async function getStreams(type, id) {
  const base = streamBase();
  if (!base || !["movie", "series", "tv"].includes(type)) return [];
  if (!/^(?:tt\d+(?::\d+:\d+)?|tmdb:(?:(?:movie|series):)?\d+(?::\d+:\d+)?)$/.test(id)) return [];
  try {
    const { data } = await axios.get(`${base}/stream/${type}/${encodeURIComponent(id)}.json`, { timeout: 7500 });
    return (Array.isArray(data?.streams) ? data.streams : [])
      .filter((stream) => stream && (/^https?:\/\//i.test(stream.url || "") || (typeof stream.infoHash === "string" && /^[a-f\d]{40}$/i.test(stream.infoHash))))
      .slice(0, 60)
      .map((stream) => ({
        stremioStream: {
          ...stream,
          name: `MovieFox · ${String(stream.name || "PenguPlay").replace(/^[🐧\s]+/u, "").slice(0, 100)}`
        }
      }));
  } catch (error) {
    console.warn("[PenguPlay]", error.response?.status || error.code || error.message);
    return [];
  }
}

module.exports = { getStreams };
