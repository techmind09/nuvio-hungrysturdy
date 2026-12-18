const { getStreamsForSite } = require("./siteProvider");
const { JUSTPLAY_SERVERS } = require("./justplayServers");
const { MOVIEBOX_SERVERS } = require("./movieboxServers");

// Combine ALL JustPlay + MovieBox HTML/JSON servers without filtering any out.
const ALL_SERVERS = [];
const seenUrls = new Set();
for (const entry of [...JUSTPLAY_SERVERS, ...MOVIEBOX_SERVERS]) {
  const [name, baseUrl, mode] = entry;
  const clean = String(baseUrl || "").replace(/\/+$/, "").toLowerCase();
  if (!clean || seenUrls.has(clean)) continue;
  seenUrls.add(clean);
  ALL_SERVERS.push([name, baseUrl, mode || "html"]);
}

async function getStreams({ title, year, type, season, episode }) {
  if (!title) return [];
  const results = await Promise.all(
    ALL_SERVERS.map(([name, baseUrl, mode]) =>
      getStreamsForSite({ name, baseUrl, mode, title, year, type, season, episode }).catch(() => [])
    )
  );
  const seen = new Set();
  return results.flat().filter((s) => s?.url && !seen.has(s.url) && seen.add(s.url));
}

module.exports = {
  getStreams,
  PROVIDERS: ALL_SERVERS.map(([name, base, mode]) => ({ name, base, mode }))
};
