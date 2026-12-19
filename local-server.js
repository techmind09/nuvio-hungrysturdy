require("./api/index").listen(process.env.PORT || 7000, () => console.log("MovieFox listening on port " + (process.env.PORT || 7000)));
