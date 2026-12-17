# MovieFox for Stremio

MovieFox offers movie, series and live sports catalogs from NetNaija, Play4u and Sflix. The hosted add-on runs on Vercel. MovieFox Local runs on your computer.

## Install the hosted add-on

1. Open [Stremio Web](https://web.stremio.com/#/addons) and choose **Add addon**.
2. Paste `https://repo-ten-dusky-76.vercel.app/manifest.json` and choose **Add**.
3. Check that the preview says **MovieFox**, then choose **Install**.

The hosted add-on can send searches and title or episode identifiers to its server and upstream providers. Use only content you are authorized to access.

This repository deploys to `repo-ten-dusky-76.vercel.app`. The older `nuvio-hungrysturdy.vercel.app` address belongs to a different Vercel project and does not receive updates from this repository. The current Vercel deployment returns Sflix streams; MovieBox and NetNaija requests receive HTTP 440 from their upstream APIs in the `bom1` region. Their streams are unavailable on this hosted deployment until upstream access is restored.

## Run locally

Use Node.js 22 or 24 and npm. From the folder containing `package.json`, run these commands.

```sh
npm ci --ignore-scripts
npm start
```

Keep the terminal open. On the same computer, install `http://127.0.0.1:7000/manifest.json` in Stremio. This entry appears as **MovieFox Local**. Press Ctrl+C in the terminal to stop it. The server listens only on the loopback address.

## Deploy on Vercel

Import the repository and leave **Root Directory** empty. Keep the repository's `vercel.json` routing and the **Other** framework preset. The function in `api/index.js` handles Stremio requests. The separate `server.js` starts the local listener.

Check `/manifest.json` on the deployment domain, then open `/catalog/movie/p4u-bollywood.json` to test a catalog. The manifest lists all catalog IDs and types.

## Troubleshooting

- **Empty row** — Hosted MovieFox tries matching Play4u or Sflix catalogs when NetNaija returns no movie or series results. The fallback may show different titles. Live Sports can be empty when the provider has no available events or is unreachable.
- **No playback** — A catalog entry does not guarantee an available stream. Some sources require a streaming server that can forward request headers. Browser support and provider availability vary.
- **Local add-on unavailable** — Confirm that `npm start` is running on the same computer and that port 7000 is free.
