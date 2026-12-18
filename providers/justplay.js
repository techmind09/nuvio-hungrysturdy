const { getStreamsForSite } = require("./siteProvider");
const { JUSTPLAY_SERVERS } = require("./justplayServers");
const { MOVIEBOX_SERVERS } = require("./movieboxServers");

const DEDICATED_HOSTS = new Set(["mydverse.com", "hindidrama.net", "katdrama.org"]);

const ALL_SERVERS = [];
const seenUrls = new Set();
for (const entry of [...JUSTPLAY_SERVERS, ...MOVIEBOX_SERVERS]) {
  const [name, baseUrl, mode] = entry;
  const clean = String(baseUrl || "").replace(/\/+$/, "").toLowerCase();
  if (!clean || seenUrls.has(clean)) continue;
  let host = "";
  try { host = new URL(clean).hostname.replace(/^www\./, ""); } catch {}
  if (DEDICATED_HOSTS.has(host)) continue;
  seenUrls.add(clean);
  ALL_SERVERS.push([name, baseUrl, mode || "html"]);
}

function getServerTasks({ title, altTitles = [], year, type, season, episode }) {
  if (!title) return [];
  return ALL_SERVERS.map(([name, baseUrl, mode]) => ({
    name,
    run: () => getStreamsForSite({ name, baseUrl, mode, title, altTitles, year, type, season, episode }).catch(() => [])
  }));
}

async function getStreams(details, onFound) {
  if (!details?.title) return [];
  const tasks = getServerTasks(details);
  const all = [];
  await Promise.all(
    tasks.map((t) =>
      t.run().then((rows) => {
        if (Array.isArray(rows) && rows.length) {
          all.push(...rows);
          if (typeof onFound === "function") onFound(rows, t.name);
        }
      })
    )
  );
  const seen = new Set();
  return all.filter((s) => s?.url && !seen.has(s.url) && seen.add(s.url));
}

module.exports = {
  getStreams,
  getServerTasks,
  PROVIDERS: ALL_SERVERS.map(([name, base, mode]) => ({ name, base, mode }))
};

