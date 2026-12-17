// Vercel entrypoint shim. Keep the Express import explicit for Vercel's detector.
const express = require('express');
const app = require('./api');
module.exports = app;
