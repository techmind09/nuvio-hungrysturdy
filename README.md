# VegaMovies for Nuvio / Stremio

VegaMovies and RogMovies addon with all **43 categories** from the [Cloudstream MovieFox provider](https://raw.githubusercontent.com/techmind09/hungrysturdy/refs/heads/main/repo.json).

## Nuvio

![VegaMovies](https://raw.githubusercontent.com/techmind09/nuvio-hungrysturdy/main/WhatsApp%20Image%202026-12-15%20at%201.22.55%20PM.jpeg)

The repository also includes a separate MovieFox scraper for Nuvio.

1. Open **Nuvio → Settings → Media → Plugins**.
2. Enable plugin providers and add the repository URL.
3. Install the repository and enable MovieFox.

```text
https://hungrysturdy-vegamovies.vercel.app/manifest.json
```

```text
https://nuvio-hungrysturdy.onrender.com/manifest.json

```

## Install in Nuvio

1. Deploy this repository and copy the active HTTPS domain from your Vercel project.
2. In Nuvio, open **Addons** and add that domain with `/manifest.json` at the end.
3. Confirm the addon name is **VegaMovies • Nuvio** and install it.

Do not use a GitHub raw-file URL: catalog, metadata and stream requests require the running server. If an older addon is installed, remove and add it again to refresh its categories.

**Hosting status (2026-12-19):** the previously listed `vegamovies-pearl.vercel.app` and `nuvio-hungrysturdy-main.vercel.app` domains return HTTP 404 `DEPLOYMENT_NOT_FOUND`. Use an active deployment domain from Vercel. A successful historical GitHub deployment check does not mean those domains still exist.

## Run locally

Use Node.js 22, 24 or 26 and npm:

```sh
npm ci --ignore-scripts
npm run build
npm start
```

On the same computer, add `http://127.0.0.1:7000/manifest.json` in Nuvio or Stremio. Keep the server running. `PORT` defaults to `7000`; `node local-server.js` starts the same server.

For a phone or TV on the same network, use your computer's LAN IP instead of `127.0.0.1`, for example `http://192.168.1.10:7000/manifest.json`. Localhost on the phone or TV refers to that device.

## All 43 categories

| Group | Categories |
| --- | --- |
| Latest | VegaMovies, RogMovies |
| Indian movies | Bollywood, Hindi Dubbed, Tamil, Telugu, Malayalam, Kannada, Punjabi, Marathi, Bengali, Gujarati |
| Dual audio | Movies, Series |
| Series | Anime, K-Drama, Netflix (both sites), Prime Video (both sites), Apple TV+, JioHotstar, WWE |
| Genres | Action, Comedy, Drama, Thriller, Horror, Sci-Fi, Romance, Animation, Crime, Adventure, Fantasy, Mystery, Documentary, Family |
| Year | 2026 on both sites |
| Quality | 4K UHD on both sites, 1080p, 60FPS |

Source rows such as Latest can contain both movies and series. Search combines both sites. Pagination counts actual source results, including Vega's 18-item pages and Rog's 20-item pages.

## Deploy on Vercel

Import this repository, use the **Other** framework preset and leave **Root Directory** empty. Keep `vercel.json`; it routes requests to `api/index.js`. The build command is `npm run build`.

The repository must include both files:

- `scripts/build-manifest.js` — generates `manifest.json` from `manifest.js`.
- `scripts/smoke-catalogs.js` — checks live category counts.

Missing the first file causes `MODULE_NOT_FOUND` during deployment.

After deploying, check these paths on the active domain:

```text
/manifest.json
/catalog/movie/rog_bollywood.json
/catalog/series/vega_anime.json
/catalog/movie/vega_latest/skip=18.json
```

Run `npm run smoke` to check all 43 live catalogs. The local check on 2026-12-19 returned titles in every category. This checks catalog availability, not video playback.

## Troubleshooting

- **DEPLOYMENT_NOT_FOUND:** verify the project still exists and use its current domain.
- **Empty category:** upstream availability or domain changes can affect results.
- **No playback:** visible titles do not guarantee available streams; hosts and player compatibility vary.
- **Local addon unavailable:** keep the server running and use the correct computer IP and port.

Use content you are authorized to access. Searches and title/episode requests are sent to upstream providers; IMDb lookup uses Cinemeta.
