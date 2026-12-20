HungrySturdy · VegaMovies

**A little less searching. A little more watching.**

HungrySturdy brings movie and series discovery into Nuvio and Stremio, with catalogs spanning Indian cinema, Hollywood, anime, K-drama and regional releases. Browse a collection, open a title and explore the sources available for it—all from your player.

![HungrySturdy artwork](https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg)

## Pick your connection

Copy one complete URL below. Each address has its own copy button.

### Render — current deployment

```text
https://nuvio-hungrysturdy.onrender.com/manifest.json
```

### Vercel — original deployment

```text
https://hungrysturdy-vegamovies.vercel.app/manifest.json
```

The original Vercel address is preserved. It was paused after the hosting account exceeded its CPU allowance on December 19, 2026; use Render while that pause remains in effect. Render's free instance can sleep when idle, so the first request may take longer.

## Make yourself at home

### Nuvio

1. Open **Settings → Media → Addons**.
2. Paste the Render manifest URL into **Addon URL**.
3. Select **Install Addon** and check that **HungrySturdy** is active.
4. Return to Home to browse its catalogs.

Use the Addons section for these manifest URLs. A GitHub repository link or a raw JSON file does not replace the running addon server.

### Stremio

Open **Addons**, paste the manifest URL into the addon search/install field, then follow the installation prompt.

You can also find the addon on [Stremio Addons](https://stremio-addons.net/addons/hungrysturdy-vegamovies).

## Follow your mood

Start with trending titles, switch to Bollywood or South Indian cinema, or settle into a series. The deployed manifest defines the exact collections your player sees.

The last live check on December 19, 2026 returned **31 catalogs**, all with results. Earlier versions documented 43 source categories; that historical count should not be confused with the current deployed lineup. Catalog availability does not guarantee that every title has a working playback source.

## Run your own copy

Use a Node.js version supported by `package.json`.

```sh
npm ci --ignore-scripts
npm run build
npm start
```

The build generates `manifest.json` from `manifest.js`. The server uses `PORT`, defaulting to `7000`.

Local manifest:

```text
http://127.0.0.1:7000/manifest.json
```

Keep the server running while using the addon. On a phone or TV, use the server computer's LAN address instead of `127.0.0.1`.

## Hosting notes

| Setting | Render |
| --- | --- |
| Service type | Node Web Service |
| Build command | `npm install && npm run build` |
| Start command | `npm start` |
| Host environment variable | `HOST=0.0.0.0` |

For Vercel, retain `vercel.json` and its API routing. After deployment, check `/manifest.json`, then test a catalog using its type and ID from that live manifest.

## When something does not load

- **HTTP 402 or deployment paused:** use an available hosting URL; rebuilding alone does not clear an account quota pause.
- **First request takes time:** allow the free hosting instance to wake up, then retry.
- **Catalog appears empty:** refresh it and check upstream availability.
- **A source will not play:** try another available source. Listing a stream is not proof that its host or format works in every player.
- **Old addon still reports errors:** disable the unavailable installation and keep the working endpoint active.

## Project links

[Source code](https://github.com/techmind09/nuvio-hungrysturdy) · [Report an issue](https://github.com/techmind09/nuvio-hungrysturdy/issues) · [Original VegaMovies provider](https://github.com/KSHITIJ8473/raghav/tree/master/VegaMovies/src/main/kotlin/com/vegamovies)

When reporting a problem, include the title, catalog or source name, error message and approximate time. Do not include passwords or access tokens.

Use content you are authorized to access. Catalog and playback availability depend on upstream providers.



## HungrySturdy Nuvio provider pack

Choose [HungrySturdy Streams or HungrySturdy Providers](./nuvio-providers/CLIENTS.md). Each has separate PC and mobile GitHub manifests. The hosted HTTPS resolver is served at `https://nuvio-hungrysturdy.onrender.com/hungrysturdy`.

## Streaming Catalogs Plus categories

The Render manifest can include Streaming Catalogs Plus movie and series categories alongside HungrySturdy's own catalogs. Both PC and mobile use the same Render manifest URL. Refresh the installed addon after deployment to load the categories.

For a self-hosted instance, set `STREMIO_CATALOG_MANIFEST_URL` in the hosting environment to your configured Streaming Catalogs Plus manifest URL. Keep the configured URL private. The server forwards catalog pages and metadata to that service. If it is unavailable, HungrySturdy's own catalogs remain available. Playback depends on source availability for each title.

## HungrySturdy · 4K HDR

Install `https://nuvio-hungrysturdy.onrender.com/bridge/manifest.json` in Nuvio or Stremio for the separate 4K HDR bridge on PC and mobile. The bridge forwards stream, metadata and subtitle requests, removes donation cards and replaces the CNCVerse Bridge display label. Playback URLs and headers stay unchanged.

For self-hosting, set `CNCVERSE_BRIDGE_MANIFEST_URL` to the configured CNCVerse manifest URL in the hosting environment. Keep that URL private. Stream availability depends on the upstream service.

Version 1.4.10 improves combined source collection and the Eclipsia search queue. Streams collects results for up to 18 seconds on the first request. Additional searches continue on the hosted service, and refreshing can reveal later results.
