# My Legal Stremio Library Addon

This is a starter Stremio addon for cataloguing media you own or are authorized to access.

## Requirements
- Node.js 18 or newer
- Internet/network access between Stremio and the machine running the addon

## Setup
1. Extract the ZIP.
2. Open a terminal in this folder.
3. Run `npm install`.
4. Run `npm start`.
5. In Stremio, open **Addons** and install this URL:
   `http://YOUR-COMPUTER-IP:7000/manifest.json`

For testing on the same device, try:
`http://127.0.0.1:7000/manifest.json`

## Customize
Edit `server.js` and replace the sample entries in `library.movie` and `library.series`.
Use artwork URLs and metadata you have rights to use.

## Playback
This starter provides catalog and metadata only. It does not extract streams from third-party
sites. If you host your own video files or have an authorized media server, playback can be
added using the official Stremio stream resource format and your authorized URLs.
