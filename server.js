const { addonBuilder, serveHTTP } = require("stremio-addon-sdk");
const manifest = require("./manifest.json");

// Replace these examples with metadata for media you own or are authorized to use.
// This starter intentionally does not scrape or resolve third-party streaming sites.
const library = {
  movie: [
    {
      id: "mylib:sample-movie",
      type: "movie",
      name: "Sample Movie",
      poster: "https://placehold.co/300x450?text=Your+Poster",
      description: "Replace this sample with your own authorized media entry."
    }
  ],
  series: [
    {
      id: "mylib:sample-series",
      type: "series",
      name: "Sample Series",
      poster: "https://placehold.co/300x450?text=Your+Poster",
      description: "Replace this sample with your own authorized series entry."
    }
  ]
};

const builder = new addonBuilder(manifest);

builder.defineCatalogHandler(({ type, id }) => {
  const expectedType = id === "my-movies" ? "movie" : "series";
  if (type !== expectedType) return Promise.resolve({ metas: [] });
  return Promise.resolve({ metas: library[type] || [] });
});

builder.defineMetaHandler(({ type, id }) => {
  const item = (library[type] || []).find(entry => entry.id === id);
  if (!item) return Promise.resolve({ meta: null });
  return Promise.resolve({ meta: item });
});

const addonInterface = builder.getInterface();
const port = Number(process.env.PORT || 7000);
serveHTTP(addonInterface, { port });
console.log(`Addon running at http://127.0.0.1:${port}/manifest.json`);
