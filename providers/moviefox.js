/**
 * HungrySturdy MovieFox v2.1.0 — Standalone Nuvio Scraper Provider
 * Zero external dependencies (pure JS + native fetch). Works directly inside Nuvio (Hermes/QuickJS) and Node 18+.
 * Contract: getStreams(tmdbId, mediaType, seasonNum, episodeNum) -> Promise<Array<Stream>>
 * Repo: https://github.com/techmind09/nuvio-hungrysturdy
 */

const TMDB_API_KEY = "e76d52f346700d0edf06fb2e938f98ad";
const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
const UA_DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const UA_MOBILE = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const SFLIX_COOKIE = "sflix_i18n_lang=en; _ga=GA1.1.622965780.1794742147; sflix_token=%22eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOjE5NjY4NTU1NTcyNzgwNjIyNzYsImF0cCI6MywiZXh0IjoiMTc5NDc0MjE0NyIsImV4cCI6MTgwMjUxODE0NywiaWF0IjoxNzk0NzQxODQ3fQ.8aOIckQOSKyISQdl85SAJvuMlhXfWodHmcPOIvlg0pM%22; vrk4n8fqhwc3jzy7pbsmgt6dx5lha2u9=01a1b98c-7aec-7761-b581-b09b7730a724_2; dom3ic8zudi28v8lr6fgphwffqoz0j6c=01a1b98c-7aec-7761-b581-b09b7730a724";
const GLOBAL_DEADLINE_MS = 16000;

function safeDecode(s) {
  const str = String(s == null ? "" : s).trim();
  try { return decodeURIComponent(str); } catch (_) { return str; }
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function withTimeout(promise, ms, fallback) {
  let timer = null;
  const timeoutPromise = new Promise(function (resolve) {
    timer = setTimeout(function () { resolve(fallback); }, ms);
  });
  return Promise.race([
    Promise.resolve(promise).then(function (v) {
      if (timer) clearTimeout(timer);
      return v;
    }, function () {
      if (timer) clearTimeout(timer);
      return fallback;
    }),
    timeoutPromise
  ]);
}

function raceAny(promises) {
  return new Promise(function (resolve, reject) {
    const arr = promises || [];
    if (!arr.length) { reject(new Error("Empty raceAny")); return; }
    let rejected = 0;
    let settled = false;
    arr.forEach(function (p) {
      Promise.resolve(p).then(function (val) {
        if (!settled) { settled = true; resolve(val); }
      }, function () {
        rejected++;
        if (!settled && rejected === arr.length) reject(new Error("All promises rejected"));
      });
    });
  });
}

function getOrigin(url) {
  const m = String(url || "").match(/^(https?:\/\/[^/?#]+)/i);
  return m ? m[1] : "";
}

function getHost(url) {
  const o = getOrigin(url);
  return o ? o.replace(/^https?:\/\//i, "").replace(/:\d+$/, "").replace(/^www\./i, "").toLowerCase() : "";
}

function toAbsolute(href, base) {
  const raw = unescapeUrl(href);
  if (!raw || raw.startsWith("#") || /^javascript:/i.test(raw) || /^data:/i.test(raw)) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("//")) return "https:" + raw;
  const origin = getOrigin(base);
  if (!origin) return "";
  if (raw.startsWith("/")) return origin + raw;
  const cleanBase = String(base || origin).split("?")[0].split("#")[0];
  const dir = cleanBase.slice(0, cleanBase.lastIndexOf("/") + 1) || (origin + "/");
  return dir + raw;
}

function encodeQuery(obj) {
  const keys = Object.keys(obj || {}).sort();
  const pairs = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = obj[k];
    if (v === undefined || v === null || v === "") continue;
    pairs.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(v)));
  }
  return pairs.join("&");
}

function unescapeUrl(raw) {
  return decodeEntities(String(raw || "")
    .replace(/\\u0026/gi, "&")
    .replace(/\\u003d/gi, "=")
    .replace(/\\u002f/gi, "/")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .trim());
}

function decodeEntities(str) {
  return String(str || "")
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(parseInt(n, 10)); })
    .replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

function stripTags(html) {
  return decodeEntities(String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim());
}

function getAttr(tag, name) {
  const re = new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i");
  const m = String(tag || "").match(re);
  return m ? decodeEntities((m[1] !== undefined ? m[1] : (m[2] !== undefined ? m[2] : m[3])) || "").trim() : "";
}

function extractAnchors(html, baseUrl) {
  const out = [];
  const src = String(html || "");
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(src)) && out.length < 250) {
    const attrStr = m[1] || "";
    const inner = m[2] || "";
    const rawHref = getAttr(attrStr, "href") || getAttr(attrStr, "data-href") || getAttr(attrStr, "data-url");
    const href = toAbsolute(rawHref, baseUrl);
    const imgAltMatch = inner.match(/<img\b[^>]*\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const imgAlt = imgAltMatch ? decodeEntities(imgAltMatch[1] || imgAltMatch[2] || "") : "";
    const text = stripTags(inner) || getAttr(attrStr, "title") || getAttr(attrStr, "oldtitle") || getAttr(attrStr, "aria-label") || imgAlt;
    if (href) {
      out.push({
        href: href,
        text: text.trim(),
        title: getAttr(attrStr, "title") || getAttr(attrStr, "oldtitle") || getAttr(attrStr, "aria-label") || "",
        alt: imgAlt.trim(),
        attrs: attrStr
      });
    }
  }
  return out;
}

function extractIframes(html, baseUrl) {
  const out = [];
  const re = /<iframe\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(String(html || ""))) && out.length < 20) {
    const attrs = m[1] || "";
    const src = toAbsolute(getAttr(attrs, "src") || getAttr(attrs, "data-src"), baseUrl);
    if (src) out.push(src);
  }
  return out;
}

function extractVideoSources(html, baseUrl) {
  const out = [];
  const re = /<(?:video|source)\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(String(html || ""))) && out.length < 20) {
    const src = toAbsolute(getAttr(m[1] || "", "src"), baseUrl);
    if (src) out.push(src);
  }
  return out;
}

function extractJsJsonVar(html, varName) {
  const s = String(html || "");
  const re = new RegExp("(?:var|let|const)\\s+" + varName + "\\s*=\\s*|window\\." + varName + "\\s*=\\s*");
  const m = re.exec(s);
  if (!m) return null;
  let idx = m.index + m[0].length;
  while (idx < s.length && /\s/.test(s[idx])) idx++;
  const open = s[idx];
  const close = open === "{" ? "}" : (open === "[" ? "]" : null);
  if (!close) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = idx; i < s.length; i++) {
    const ch = s[i];
    if (esc) { esc = false; continue; }
    if (ch === "\\") { esc = true; continue; }
    if (ch === '"') { inStr = !inStr; continue; }
    if (!inStr) {
      if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(s.slice(idx, i + 1)); } catch (_) { return null; }
        }
      }
    }
  }
  return null;
}

async function httpFetch(url, opts) {
  const options = opts || {};
  const timeoutMs = options.timeout || 5000;
  let controller = null;
  let timer = null;
  try {
    if (typeof AbortController !== "undefined") {
      controller = new AbortController();
      timer = setTimeout(function () { try { controller.abort(); } catch (_) {} }, timeoutMs);
    }
    const fetchOpts = {
      method: options.method || "GET",
      headers: options.headers || {},
      ...(options.body !== undefined ? { body: options.body } : {}),
      ...(options.redirect ? { redirect: options.redirect } : {}),
      ...(controller ? { signal: controller.signal } : {})
    };
    const resp = await withTimeout(fetch(url, fetchOpts), timeoutMs + 250, null);
    if (!resp) throw new Error("Timeout");
    return resp;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function httpText(url, opts) {
  const resp = await httpFetch(url, opts);
  const text = await resp.text();
  return { status: resp.status, ok: resp.ok, url: resp.url || url, headers: resp.headers, text: text };
}

async function httpJson(url, opts) {
  const resp = await httpFetch(url, opts);
  const text = await resp.text();
  let data = null;
  try { data = JSON.parse(text); } catch (_) { data = null; }
  return { status: resp.status, ok: resp.ok, url: resp.url || url, headers: resp.headers, data: data, text: text };
}

function getHeader(headers, name) {
  if (!headers) return "";
  try {
    if (typeof headers.get === "function") return headers.get(name) || headers.get(name.toLowerCase()) || "";
    const low = name.toLowerCase();
    const keys = Object.keys(headers);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === low) return String(headers[keys[i]] || "");
    }
  } catch (_) {}
  return "";
}


// =========================================================================
// Pure-JS UTF-8, Base64, MD5, HMAC-MD5 & AES-128/256-CBC (Zero Node Deps)
// =========================================================================

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function utf8ToBytes(str) {
  const s = String(str || "");
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) {
      const c2 = s.charCodeAt(++i);
      const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return out;
}

function bytesToUtf8(bytes) {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b1 = bytes[i++];
    if (b1 < 0x80) out += String.fromCharCode(b1);
    else if (b1 >= 0xc0 && b1 < 0xe0 && i < bytes.length) {
      out += String.fromCharCode(((b1 & 0x1f) << 6) | (bytes[i++] & 0x3f));
    } else if (b1 >= 0xe0 && b1 < 0xf0 && i + 1 < bytes.length) {
      out += String.fromCharCode(((b1 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    } else if (b1 >= 0xf0 && i + 2 < bytes.length) {
      const cp = (((b1 & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)) - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function bytesToB64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const trip = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(trip >> 18) & 63];
    out += B64_CHARS[(trip >> 12) & 63];
    out += i + 1 < bytes.length ? B64_CHARS[(trip >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? B64_CHARS[trip & 63] : "=";
  }
  return out;
}

function b64ToBytes(input) {
  const clean = String(input || "").replace(/-/g, "+").replace(/_/g, "/").replace(/[^A-Za-z0-9+/]/g, "");
  const out = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = B64_CHARS.indexOf(clean[i]);
    const c2 = i + 1 < clean.length ? B64_CHARS.indexOf(clean[i + 1]) : -1;
    const c3 = i + 2 < clean.length ? B64_CHARS.indexOf(clean[i + 2]) : -1;
    const c4 = i + 3 < clean.length ? B64_CHARS.indexOf(clean[i + 3]) : -1;
    if (c1 < 0 || c2 < 0) break;
    out.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0) out.push(((c2 & 15) << 4) | (c3 >> 2));
    if (c4 >= 0) out.push(((c3 & 3) << 6) | c4);
  }
  return out;
}

function b64Decode(str) {
  try { return bytesToUtf8(b64ToBytes(str)).trim(); } catch (_) { return ""; }
}

function randomHex(len) {
  let out = "";
  const hex = "0123456789abcdef";
  for (let i = 0; i < len; i++) out += hex[Math.floor(Math.random() * 16)];
  return out;
}

function randomUuid() {
  return randomHex(8) + "-" + randomHex(4) + "-4" + randomHex(3) + "-8" + randomHex(3) + "-" + randomHex(12);
}

// MD5 (RFC 1321) operating on byte arrays
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];
const MD5_K = [];
for (let _i = 0; _i < 64; _i++) MD5_K[_i] = Math.floor(Math.abs(Math.sin(_i + 1)) * 0x100000000) >>> 0;

function md5Bytes(inputBytes) {
  const bytes = inputBytes.slice();
  const origBitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) bytes.push(0);
  for (let i = 0; i < 4; i++) bytes.push((origBitLen >>> (8 * i)) & 0xff);
  const hiLen = Math.floor(origBitLen / 0x100000000);
  for (let i = 0; i < 4; i++) bytes.push((hiLen >>> (8 * i)) & 0xff);

  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Array(16);
  for (let off = 0; off < bytes.length; off += 64) {
    for (let j = 0; j < 16; j++) {
      const idx = off + j * 4;
      M[j] = (bytes[idx] | (bytes[idx + 1] << 8) | (bytes[idx + 2] << 16) | (bytes[idx + 3] << 24)) >>> 0;
    }
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | ((~B) & D); g = i; }
      else if (i < 32) { F = (D & B) | ((~D) & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
      else { F = C ^ (B | (~D)); g = (7 * i) & 15; }
      const tmp = (F + A + MD5_K[i] + M[g]) >>> 0;
      const rot = ((tmp << MD5_S[i]) | (tmp >>> (32 - MD5_S[i]))) >>> 0;
      A = D; D = C; C = B; B = (B + rot) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  const out = [];
  const words = [a0, b0, c0, d0];
  for (let w = 0; w < 4; w++) {
    out.push(words[w] & 0xff, (words[w] >>> 8) & 0xff, (words[w] >>> 16) & 0xff, (words[w] >>> 24) & 0xff);
  }
  return out;
}

function md5Hex(strOrBytes) {
  const bytes = Array.isArray(strOrBytes) ? strOrBytes : utf8ToBytes(strOrBytes);
  const digest = md5Bytes(bytes);
  let hex = "";
  for (let i = 0; i < digest.length; i++) hex += (digest[i] < 16 ? "0" : "") + digest[i].toString(16);
  return hex;
}

function hmacMd5Base64(keyBytes, messageStr) {
  let k = keyBytes.slice();
  if (k.length > 64) k = md5Bytes(k);
  while (k.length < 64) k.push(0);
  const ipad = [], opad = [];
  for (let i = 0; i < 64; i++) { ipad.push(k[i] ^ 0x36); opad.push(k[i] ^ 0x5c); }
  const inner = md5Bytes(ipad.concat(utf8ToBytes(messageStr)));
  return bytesToB64(md5Bytes(opad.concat(inner)));
}

// AES-128/256-CBC Decrypt (pure JS, FIPS-197, generated S-box & InvS-box)
const AES_SBOX = new Array(256);
const AES_ISBOX = new Array(256);
(function initAesTables() {
  function gmul(a, b) {
    let p = 0;
    for (let i = 0; i < 8; i++) {
      if (b & 1) p ^= a;
      const hi = a & 0x80;
      a = (a << 1) & 0xff;
      if (hi) a ^= 0x1b;
      b >>>= 1;
    }
    return p;
  }
  function rotl8(x, n) { return ((x << n) | (x >>> (8 - n))) & 0xff; }
  for (let x = 0; x < 256; x++) {
    let inv = 0;
    if (x !== 0) {
      let y = 1;
      for (let i = 0; i < 254; i++) y = gmul(y, x);
      inv = y;
    }
    const s = inv ^ rotl8(inv, 1) ^ rotl8(inv, 2) ^ rotl8(inv, 3) ^ rotl8(inv, 4) ^ 0x63;
    AES_SBOX[x] = s;
    AES_ISBOX[s] = x;
  }
})();

function aesGmul(a, b) {
  let p = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) p ^= a;
    const hi = a & 0x80;
    a = (a << 1) & 0xff;
    if (hi) a ^= 0x1b;
    b >>>= 1;
  }
  return p;
}

const AES_RCON = [0, 1, 2, 4, 8, 16, 32, 64, 128, 27, 54];

function aesKeyExpand(keyBytes) {
  const Nk = keyBytes.length / 4; // 4 (AES-128) or 8 (AES-256)
  const Nr = Nk + 6;              // 10 or 14
  const totalWords = 4 * (Nr + 1);
  const w = new Array(totalWords);
  for (let i = 0; i < Nk; i++) {
    w[i] = [keyBytes[4 * i], keyBytes[4 * i + 1], keyBytes[4 * i + 2], keyBytes[4 * i + 3]];
  }
  for (let i = Nk; i < totalWords; i++) {
    let t = w[i - 1].slice();
    if (i % Nk === 0) {
      t = [AES_SBOX[t[1]] ^ AES_RCON[i / Nk], AES_SBOX[t[2]], AES_SBOX[t[3]], AES_SBOX[t[0]]];
    } else if (Nk > 6 && i % Nk === 4) {
      t = [AES_SBOX[t[0]], AES_SBOX[t[1]], AES_SBOX[t[2]], AES_SBOX[t[3]]];
    }
    w[i] = [w[i - Nk][0] ^ t[0], w[i - Nk][1] ^ t[1], w[i - Nk][2] ^ t[2], w[i - Nk][3] ^ t[3]];
  }
  return { w: w, Nr: Nr };
}

function aesDecryptBlock(block, expanded) {
  const w = expanded.w;
  const Nr = expanded.Nr;
  const s = block.slice();
  function addRK(r) {
    for (let c = 0; c < 4; c++) {
      const rw = w[r * 4 + c];
      s[4 * c] ^= rw[0]; s[4 * c + 1] ^= rw[1]; s[4 * c + 2] ^= rw[2]; s[4 * c + 3] ^= rw[3];
    }
  }
  function invShiftRows() {
    let t;
    t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
  }
  function invSubBytes() {
    for (let i = 0; i < 16; i++) s[i] = AES_ISBOX[s[i]];
  }
  function invMixCols() {
    for (let c = 0; c < 4; c++) {
      const i = c * 4;
      const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
      s[i]     = aesGmul(a0, 14) ^ aesGmul(a1, 11) ^ aesGmul(a2, 13) ^ aesGmul(a3, 9);
      s[i + 1] = aesGmul(a0, 9)  ^ aesGmul(a1, 14) ^ aesGmul(a2, 11) ^ aesGmul(a3, 13);
      s[i + 2] = aesGmul(a0, 13) ^ aesGmul(a1, 9)  ^ aesGmul(a2, 14) ^ aesGmul(a3, 11);
      s[i + 3] = aesGmul(a0, 11) ^ aesGmul(a1, 13) ^ aesGmul(a2, 9)  ^ aesGmul(a3, 14);
    }
  }

  addRK(Nr);
  for (let r = Nr - 1; r >= 1; r--) {
    invShiftRows();
    invSubBytes();
    addRK(r);
    invMixCols();
  }
  invShiftRows();
  invSubBytes();
  addRK(0);
  return s;
}

function aesCbcDecryptUtf8(cipherB64, keyBytes, ivBytes) {
  try {
    const ct = b64ToBytes(cipherB64);
    if (!ct.length || (ct.length % 16) !== 0) return "";
    const expanded = aesKeyExpand(keyBytes);
    const out = [];
    let prev = ivBytes.slice(0, 16);
    for (let off = 0; off < ct.length; off += 16) {
      const blk = ct.slice(off, off + 16);
      const dec = aesDecryptBlock(blk, expanded);
      for (let j = 0; j < 16; j++) out.push(dec[j] ^ prev[j]);
      prev = blk;
    }
    const pad = out[out.length - 1];
    if (pad < 1 || pad > 16) return "";
    for (let i = out.length - pad; i < out.length; i++) {
      if (out[i] !== pad) return "";
    }
    return bytesToUtf8(out.slice(0, out.length - pad));
  } catch (_) {
    return "";
  }
}


// =========================================================================
// Strict Title Matcher v2.1 (Roman + Word numbers, Sequel guard, AltTitles)
// =========================================================================

const NUM_WORD_MAP = {
  one: "1", two: "2", three: "3", four: "4", five: "5",
  six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  i: "1", ii: "2", iii: "3", iv: "4", v: "5",
  vi: "6", vii: "7", viii: "8", ix: "9", x: "10"
};

const STOP_WORDS = { the: 1, a: 1, an: 1, of: 1, and: 1, in: 1, on: 1, to: 1, for: 1, at: 1, by: 1, from: 1, with: 1 };

const NOISE_PHRASE_RE =
  /\b(?:hindi\s*dubbed|bangla\s*dubbed|bengali\s*dubbed|tamil\s*dubbed|telugu\s*dubbed|malayalam\s*dubbed|kannada\s*dubbed|english\s*dubbed|dual\s*audio|multi\s*audio|hin\s*eng|hindi\s*org|esubs?|msubs?|web[- ]?dl|web[- ]?rip|hdrip|bluray|blu[- ]?ray|dvdrip|hdts|hdcam|camrip|predvd|hevc|x264|x265|h\.?264|h\.?265|10bit|60fps|4k|uhd|fhd|2160p|1440p|1080p|720p|480p|360p|hdr10\+?|hdr|dolby|atmos|ddp?5\.?1|aac|ac3|full\s*movie|full\s*series|watch\s*online|download|all\s*episodes?|complete\s*series|complete\s*season|hq\s*dub|uncut|unrated|extended|remastered|nf|amzn|dsnp|jiocinema|hotstar|zee5|sonyliv|mx\s*player|china\s*short\s*drama|korean\s*drama|chinese\s*drama|japanese\s*drama|thai\s*drama|turkish\s*drama|short\s*drama\s*series)\b/gi;

const TRAILING_TAG_RE =
  /\b(?:hindi|hinglish|tamil|telugu|malayalam|kannada|bengali|bangla|punjabi|marathi|gujarati|english|korean|chinese|japanese|thai|turkish|south|indian|dubbed|dub|org|hq|hd|sd|mp4|mkv|avi|sub|eng|hin|tam|tel|mal|kan|ben|multi|dual)\b/gi;

function extractYear(raw) {
  const s = String(raw || "");
  const paren = s.match(/\((\s*(?:19|20)\d{2}\s*)\)/);
  if (paren && paren[1]) return parseInt(paren[1].trim(), 10);
  const plain = s.match(/\b((?:19|20)\d{2})\b/);
  return plain && plain[1] ? parseInt(plain[1], 10) : 0;
}

function extractSeasonFromText(raw) {
  const m = String(raw || "").match(/\b(?:season|s)\s*0*(\d{1,2})\b/i);
  return m && m[1] ? parseInt(m[1], 10) : 0;
}

function extractEpisodeFromText(raw) {
  const s = String(raw || "");
  const range = s.match(/\b(?:episode|ep\.?|e)[\s._-]*0*(\d+)\s*[-_]\s*0*(\d+)\b/i);
  if (range) return { start: parseInt(range[1], 10), end: parseInt(range[2], 10), season: 0 };
  const seEp = s.match(/\bs0*(\d{1,2})[\s._-]*e0*(\d{1,3})\b/i);
  if (seEp) return { season: parseInt(seEp[1], 10), start: parseInt(seEp[2], 10), end: parseInt(seEp[2], 10) };
  const single = s.match(/\b(?:episode|ep\.?|e)[\s._-]*0*(\d{1,3})\b/i);
  if (single) return { start: parseInt(single[1], 10), end: parseInt(single[1], 10), season: 0 };
  return null;
}

function matchesEpisode(text, season, episode) {
  const targetEp = Number(episode) || 1;
  const targetSe = Number(season) || 1;
  const info = extractEpisodeFromText(text);
  if (!info) return false;
  if (info.season && info.season !== targetSe) return false;
  return targetEp >= info.start && targetEp <= info.end;
}

function cleanTitleText(raw) {
  const s1 = String(raw || "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*(?:dubbed|audio|sub|esub|hindi|tamil|telugu|korean|china|chinese|japanese|thai|turkish|movie|series|season|episode|\d{3,4}p|\b(?:19|20)\d{2}\b)[^)]*\)/gi, " ")
    .replace(/^\s*watch\s+/i, "")
    .replace(/\s*\|\|.*$/, "")
    .replace(/\s*\|\s*(?:complete|full|hindi|watch|all|download).*$/i, "")
    .replace(/\s*[–—-]\s*(?:watch|full|all\s*episodes?|episode\s*\d+|ep\.?\s*\d+).*$/i, "")
    .replace(/\b(?:season|s)\s*0*\d{1,2}(?:\s*(?:to|-)\s*\d{1,2})?\b.*$/i, " ")
    .replace(/\b(?:episode|ep\.?)\s*0*\d+\b.*$/i, " ")
    .replace(NOISE_PHRASE_RE, " ")
    .replace(/\((?:19|20)\d{2}\)/g, " ")
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[ :|–—-]+|[ :|–—-]+$/g, "")
    .trim();
  if (!s1) return "";
  const s2 = s1.replace(TRAILING_TAG_RE, " ").replace(/\s+/g, " ").replace(/^[ :|–—-]+|[ :|–—-]+$/g, "").trim();
  return s2.length >= 2 ? s2 : s1;
}

function tokenize(raw, dropStop) {
  const base = cleanTitleText(raw).toLowerCase().replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  if (!base) return [];
  const toks = base.split(/\s+/).filter(Boolean).map(function (t) { return NUM_WORD_MAP[t] || t; });
  if (!dropStop) return toks;
  const filt = toks.filter(function (t) { return !STOP_WORDS[t]; });
  return filt.length ? filt : toks;
}

function stripPartMarkers(tokens) {
  return tokens.filter(function (t) { return t !== "part" && t !== "chapter" && t !== "vol" && t !== "volume" && t !== "1"; });
}

function extractSequelNumber(raw) {
  const cleaned = cleanTitleText(raw).toLowerCase();
  const pm = cleaned.match(/\b(?:part|chapter|vol|volume)\s*([1-9]|1[0-9]|one|two|three|four|five|six|seven|eight|nine|ten|i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/i);
  if (pm && pm[1]) {
    const n = NUM_WORD_MAP[pm[1].toLowerCase()] || pm[1];
    return n === "1" ? "" : n;
  }
  const toks = tokenize(cleaned, false);
  if (toks.length >= 2) {
    if (/^[2-9]$|^1[0-9]$/.test(toks[toks.length - 1])) return toks[toks.length - 1];
    if (toks.length >= 3 && /^[2-9]$|^1[0-9]$/.test(toks[1])) return toks[1];
  }
  return "";
}

function scoreSinglePair(wantedRaw, candRaw, opts) {
  const o = opts || {};
  const wClean = cleanTitleText(wantedRaw) || String(wantedRaw || "").trim();
  const cClean = cleanTitleText(candRaw) || String(candRaw || "").trim();
  if (!wClean || !cClean) return 0;

  const wcp = stripPartMarkers(tokenize(wClean, false)).join("");
  const ccp = stripPartMarkers(tokenize(cClean, false)).join("");
  if (!wcp || !ccp) return 0;

  const wbp = stripPartMarkers(tokenize(wClean.split(":")[0], false)).join("");
  const cbp = stripPartMarkers(tokenize(cClean.split(":")[0], false)).join("");

  let score = 0;
  if (ccp === wcp) score = 100;
  else if (cbp && wbp && cbp === wbp && wbp.length >= 4) score = 88;
  else if (ccp.indexOf(wcp) === 0 || wcp.indexOf(ccp) === 0) {
    score = 56 + Math.round(30 * Math.min(ccp.length, wcp.length) / Math.max(ccp.length, wcp.length));
  } else if (ccp.indexOf(wcp) >= 0 && wcp.length >= 4) score = 52;
  else if (wcp.indexOf(ccp) >= 0 && ccp.length >= 4) score = 50;

  const wsArr = stripPartMarkers(tokenize(wClean, true));
  const csArr = stripPartMarkers(tokenize(cClean, true));
  if (wsArr.length && csArr.length) {
    const ws = {}, cs = {};
    for (let i = 0; i < wsArr.length; i++) ws[wsArr[i]] = 1;
    for (let i = 0; i < csArr.length; i++) cs[csArr[i]] = 1;
    const wk = Object.keys(ws), ck = Object.keys(cs);
    let inter = 0;
    for (let i = 0; i < wk.length; i++) if (cs[wk[i]]) inter++;
    const union = wk.length + ck.length - inter;
    const jac = inter / union;
    const ts = 38 * jac + 24 * Math.max(inter / wk.length, inter / ck.length);
    if (ts > score) score = ts;
    else if (score < 95 && inter > 0) score += 18 * jac;
  }

  const wSeq = extractSequelNumber(wClean);
  const cSeq = extractSequelNumber(cClean);
  if (wSeq !== cSeq) {
    const wSub = wClean.indexOf(":") >= 0 ? stripPartMarkers(tokenize(wClean.split(":").slice(1).join(" "), false)).join("") : "";
    const cSub = cClean.indexOf(":") >= 0 ? stripPartMarkers(tokenize(cClean.split(":").slice(1).join(" "), false)).join("") : "";
    const sameSub = Boolean(wSub && cSub && wSub.length >= 3 && (cSub.indexOf(wSub) >= 0 || wSub.indexOf(cSub) >= 0));
    if (!sameSub) {
      if (wSeq && !cSeq) score -= 50;
      else if (!wSeq && cSeq) score -= 40;
      else score -= 65;
    }
  }

  const ty = Number(o.year) || extractYear(wantedRaw);
  const cy = Number(o.candYear) || extractYear(candRaw);
  if (ty > 1900 && cy > 1900) {
    const d = Math.abs(ty - cy);
    if (d === 0) score += 18;
    else if (d === 1) score += 8;
    else score -= 35;
  }
  if (o.type && o.candType) score += (o.type === o.candType ? 10 : -20);
  if (o.type === "series" && Number(o.season) > 0) {
    const cse = Number(o.candSeason) || extractSeasonFromText(candRaw);
    if (cse > 0) score += (cse === Number(o.season) ? 14 : -25);
  }
  return Math.max(0, Math.round(score));
}

function scoreTitleMatch(wantedRaw, candRaw, opts) {
  const names = [wantedRaw];
  const alts = opts && Array.isArray(opts.altTitles) ? opts.altTitles : [];
  for (let i = 0; i < alts.length; i++) {
    if (alts[i] && names.indexOf(alts[i]) < 0) names.push(alts[i]);
  }
  let best = 0;
  for (let i = 0; i < names.length; i++) {
    const s = scoreSinglePair(names[i], candRaw, opts);
    if (s > best) best = s;
  }
  return best;
}

function pickBestMatch(candidates, wantedTitle, getTitle, opts, threshold) {
  const minScore = threshold || 48;
  let best = null;
  let bestScore = 0;
  for (let i = 0; i < (candidates || []).length; i++) {
    const cand = candidates[i];
    const ct = typeof getTitle === "function" ? getTitle(cand) : (cand.title || cand.name || "");
    const eOpts = Object.assign({}, opts || {}, {
      candYear: cand.year || extractYear(ct),
      candType: cand.type || undefined,
      candSeason: cand.season || undefined
    });
    const sc = scoreTitleMatch(wantedTitle, ct, eOpts);
    if (sc > bestScore) { bestScore = sc; best = { item: cand, score: sc, matchedTitle: ct }; }
  }
  return best && best.score >= minScore ? best : null;
}

function rankMatches(candidates, wantedTitle, getTitle, opts, threshold, limit) {
  const minScore = threshold || 45;
  const maxItems = limit || 2;
  const scored = [];
  for (let i = 0; i < (candidates || []).length; i++) {
    const cand = candidates[i];
    const ct = typeof getTitle === "function" ? getTitle(cand) : (cand.title || cand.name || "");
    const eOpts = Object.assign({}, opts || {}, {
      candYear: cand.year || extractYear(ct),
      candType: cand.type || undefined,
      candSeason: cand.season || undefined
    });
    const sc = scoreTitleMatch(wantedTitle, ct, eOpts);
    if (sc >= minScore) scored.push({ item: cand, score: sc, matchedTitle: ct });
  }
  scored.sort(function (a, b) { return b.score - a.score; });
  return scored.slice(0, maxItems);
}

function normalizeQuality(raw) {
  const s = String(raw || "").toLowerCase();
  if (s.indexOf("4320") >= 0 || s.indexOf("8k") >= 0) return "8K";
  if (s.indexOf("2160") >= 0 || s.indexOf("4k") >= 0 || s.indexOf("uhd") >= 0) return "4K";
  if (s.indexOf("1440") >= 0 || s.indexOf("2k") >= 0) return "1440p";
  if (s.indexOf("1080") >= 0 || s.indexOf("fhd") >= 0) return "1080p";
  if (s.indexOf("720") >= 0 || s.indexOf(" hd") >= 0) return "720p";
  if (s.indexOf("480") >= 0 || s.indexOf("sd") >= 0) return "480p";
  if (s.indexOf("360") >= 0) return "360p";
  return "HD";
}

function qualityScore(q) {
  const s = String(q || "").toLowerCase();
  if (s.indexOf("8k") >= 0 || s.indexOf("4320") >= 0) return 500;
  if (s.indexOf("4k") >= 0 || s.indexOf("2160") >= 0) return 400;
  if (s.indexOf("1440") >= 0 || s.indexOf("2k") >= 0) return 300;
  if (s.indexOf("1080") >= 0) return 200;
  if (s.indexOf("720") >= 0) return 100;
  if (s.indexOf("auto") >= 0 || s.indexOf("hd") >= 0) return 80;
  if (s.indexOf("480") >= 0) return 50;
  if (s.indexOf("360") >= 0) return 30;
  return 60;
}

function detectFormat(url) {
  const clean = String(url || "").toLowerCase().split("?")[0].split("#")[0];
  if (clean.endsWith(".m3u8") || String(url).toLowerCase().indexOf(".m3u8") >= 0) return "m3u8";
  if (clean.endsWith(".mpd") || String(url).toLowerCase().indexOf(".mpd") >= 0) return "mpd";
  if (clean.endsWith(".mkv")) return "mkv";
  return "mp4";
}

function shortLangTag(raw) {
  const v = String(raw || "").trim().toLowerCase();
  if (!v || v === "original" || v === "audio" || v === "unknown") return "";
  if (v.indexOf("hindi") >= 0 || v === "hi" || v === "hin") return "HI";
  if (v.indexOf("english") >= 0 || v === "en" || v === "eng") return "EN";
  if (v.indexOf("tamil") >= 0 || v === "ta" || v === "tam") return "TA";
  if (v.indexOf("telugu") >= 0 || v === "te" || v === "tel") return "TE";
  if (v.indexOf("malayalam") >= 0 || v === "ml" || v === "mal") return "ML";
  if (v.indexOf("kannada") >= 0 || v === "kn" || v === "kan") return "KN";
  if (v.indexOf("bengali") >= 0 || v.indexOf("bangla") >= 0 || v === "bn") return "BN";
  if (v.indexOf("punjabi") >= 0 || v === "pa") return "PA";
  if (v.indexOf("korean") >= 0 || v === "ko" || v === "kor") return "KO";
  if (v.indexOf("chinese") >= 0 || v.indexOf("mandarin") >= 0 || v === "zh") return "ZH";
  if (v.indexOf("japanese") >= 0 || v === "ja" || v === "jp" || v === "jpn") return "JA";
  if (v.indexOf("turkish") >= 0 || v === "tr") return "TR";
  if (v.indexOf("multi") >= 0 || v.indexOf("dual") >= 0) return "MULTI";
  return v.length <= 5 ? v.toUpperCase() : v.slice(0, 3).toUpperCase();
}

function buildSearchQueries(title, altTitles) {
  const rawList = [title].concat(Array.isArray(altTitles) ? altTitles : []);
  const out = [];
  for (let i = 0; i < rawList.length; i++) {
    const raw = String(rawList[i] || "").trim();
    if (!raw) continue;
    const clean = cleanTitleText(raw);
    const noColon = raw.replace(/[:|–—-]+/g, " ").replace(/\s+/g, " ").trim();
    const beforeColon = raw.split(":")[0].trim();
    const cands = [raw, clean, noColon, beforeColon];
    for (let j = 0; j < cands.length; j++) {
      if (cands[j] && cands[j].length >= 2 && out.indexOf(cands[j]) < 0) out.push(cands[j]);
    }
  }
  return out;
}


// =========================================================================
// Multi-Host Extractors (HubCloud, GDFlix, MultiCloud, DLInstant, KMCloud,
// XCloud, TeraBox, GDrive, StreamTape, Voe, Pixeldrain, GoFile, RavokBuzz, etc.)
// =========================================================================

let dynamicUrlsCache = { data: null, exp: 0 };

async function getDynamicBaseUrl(key, fallback) {
  try {
    if (!dynamicUrlsCache.data || Date.now() > dynamicUrlsCache.exp) {
      const r = await httpJson("https://raw.githubusercontent.com/SaurabhKaperwan/Utils/refs/heads/main/urls.json", { timeout: 3000 });
      if (r.data && typeof r.data === "object") dynamicUrlsCache = { data: r.data, exp: Date.now() + 1800000 };
    }
    const v = dynamicUrlsCache.data && dynamicUrlsCache.data[key];
    return typeof v === "string" && /^https?:\/\//i.test(v) ? v.replace(/\/+$/, "") : fallback;
  } catch (_) { return fallback; }
}

function detectHost(url) {
  const u = String(url || "").toLowerCase();
  if (u.indexOf("hubcloud") >= 0 || u.indexOf("gamerxyt") >= 0) return "HubCloud";
  if (u.indexOf("gdflix") >= 0 || u.indexOf("gdlink") >= 0) return "GDFlix";
  if (u.indexOf("multicloudlinks") >= 0) return "MultiCloud";
  if (u.indexOf("dlinstant") >= 0 || u.indexOf("reqinstant") >= 0) return "DLInstant";
  if (u.indexOf("howblogs") >= 0) return "HowBlogs";
  if (u.indexOf("kmcloud") >= 0 || u.indexOf("skydrop") >= 0 || u.indexOf("magiclinks") >= 0) return "KMCloud";
  if (u.indexOf("mcloud.") >= 0) return "mCloud";
  if (u.indexOf("vegadrive.") >= 0) return "VegaDrive";
  if (u.indexOf("dotflix.") >= 0) return "DOTFLIX";
  if (u.indexOf("drive.olamovies") >= 0) return "OMDrive";
  if (u.indexOf("hbplay.pages.dev") >= 0) return "HBPlay";
  if (u.indexOf("fuckingfast.net") >= 0) return "BuzzServer";
  if (u.indexOf("goflix.sbs") >= 0) return "GoFlix";
  if (u.indexOf("send.now") >= 0) return "SendNow";
  if (u.indexOf("vikingfile.") >= 0) return "VikingFile";
  if (u.indexOf("buzzheavier.") >= 0 || u.indexOf("bzzhr.co") >= 0) return "Buzzheavier";
  if (u.indexOf("pixeldrain.") >= 0 || u.indexOf("pixelserver") >= 0) return "Pixeldrain";
  if (u.indexOf("xcloud") >= 0) return "XCloud";
  if (/terabox|1024tera|terasharelink|4funbox|mirrobox|nephobox/i.test(u)) return "TeraBox";
  if (u.indexOf("voe.") >= 0) return "Voe";
  if (/streamtape\.|shavetape\.|strcloud\.|strtape\.|stape\.fun/i.test(u)) return "StreamTape";
  if (u.indexOf("gofile.") >= 0) return "GoFile";
  if (u.indexOf("ravok.buzz") >= 0) return "RavokBuzz";
  if (u.indexOf("flixcloud.") >= 0) return "FlixCloud";
  if (/abyssplayer\.|abysscdn\.|short\.icu/i.test(u)) return "AbyssPlayer";
  if (u.indexOf("hubcdn.") >= 0) return "HubCDN";
  if (u.indexOf("hubdrive.") >= 0 || u.indexOf("drivehub") >= 0) return "HubDrive";
  if (u.indexOf(".r2.dev") >= 0 || u.indexOf("r2.cloudflarestorage.com") >= 0) return "Cloudflare R2";
  if (/googleusercontent\.com|drive\.google\.com|docs\.google\.com|driveleech/i.test(u)) return "GDrive";
  if (u.indexOf("workers.dev") >= 0) return "Worker";
  return "Direct";
}

function isBlockedAsset(url) {
  const u = String(url || "").toLowerCase();
  return !/^https?:\/\//i.test(u) ||
    /\.(?:webp|jpg|jpeg|png|gif|svg|ico|css|js|woff2?)(?:\?|$)/i.test(u) ||
    /t\.me\/|telegram|whatsapp|facebook\.com|twitter\.com|instagram\.com|kmphotos\.|download99\.php|ardance\.org|invoke_layer|machb\.org|5gvci\.com|llvpn\.com|zeusy\.wiki|viinyzfu\.com|join4ra\.com/i.test(u);
}

function isDirectPlayableUrl(url) {
  const u = String(url || "").toLowerCase();
  if (!/^https?:\/\//i.test(u) || isBlockedAsset(u)) return false;
  const path = u.split("?")[0].split("#")[0];
  if (path.endsWith(".php") || path.endsWith(".html")) return false;
  return /\.(?:mp4|m3u8|mkv|webm|mpd)$/.test(path) ||
    /pixeldrain\.(?:com|dev|net)\/api\/file\//.test(u) ||
    /video-downloads\.googleusercontent\.com|r2\.cloudflarestorage\.com|\.r2\.dev\//.test(u);
}

function cleanMediaCandidates(html, baseUrl) {
  const text = unescapeUrl(html);
  const found = [];
  const seen = {};
  const patterns = [
    /(https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4|mkv|webm|mpd)(?:\?[^\s"'<>]*)?)/gi,
    /(https?:\/\/video-downloads\.googleusercontent\.com\/[^\s"'<>]+)/gi,
    /(https?:\/\/[^\s"'<>]*r2\.cloudflarestorage\.com\/[^\s"'<>]+)/gi,
    /(https?:\/\/[^\s"'<>]+\.r2\.dev\/[^\s"'<>]+)/gi
  ];
  for (let p = 0; p < patterns.length; p++) {
    let m;
    while ((m = patterns[p].exec(text)) && found.length < 15) {
      const cleaned = toAbsolute(m[1].replace(/[,;)}\]]+$/, ""), baseUrl);
      if (cleaned && !isBlockedAsset(cleaned) && !seen[cleaned]) { seen[cleaned] = 1; found.push(cleaned); }
    }
  }
  return found;
}

function unpackBase64Chunks(html) {
  const chunks = [];
  const re = /["']([A-Za-z0-9+/=]{40,})["']/g;
  let m;
  let count = 0;
  while ((m = re.exec(String(html || ""))) && count < 10) {
    const dec = b64Decode(m[1]);
    if (dec && dec.indexOf("http") >= 0) { chunks.push(dec); count++; }
  }
  return chunks.join("\n");
}

async function decodeSafelink(url, referer) {
  const cm = String(url).match(/[?&]code=([^&#]+)/i);
  if (!cm || !cm[1]) return null;
  try {
    const code = safeDecode(cm[1]);
    const r = await httpJson("https://safe.sohojgyan.com/api/decode/" + encodeURIComponent(code), {
      timeout: 3500,
      headers: { "User-Agent": UA_MOBILE, Accept: "application/json, text/plain, */*", Referer: referer || url }
    });
    const orig = r.data && r.data.success && r.data.data ? r.data.data.original_url : "";
    return orig && /^https?:\/\//i.test(orig) ? unescapeUrl(orig) : null;
  } catch (_) { return null; }
}

function extractPixeldrain(url) {
  const m = String(url).match(/pixeldrain\.(com|dev|net)\/(?:u|api\/file|l)\/([a-zA-Z0-9_-]+)/i);
  if (!m) return [];
  const tld = m[1].toLowerCase();
  return [{
    server: "Pixeldrain",
    url: "https://pixeldrain." + tld + "/api/file/" + m[2] + "?download",
    quality: "HD",
    headers: { "User-Agent": UA_DESKTOP, Referer: "https://pixeldrain." + tld + "/" }
  }];
}

async function extractGoFile(url) {
  const m = String(url).match(/gofile\.io\/d\/([a-zA-Z0-9]+)/i);
  if (!m) return [];
  try {
    const acc = await httpJson("https://api.gofile.io/accounts", { method: "POST", timeout: 3000, headers: { "User-Agent": UA_DESKTOP } });
    const token = acc.data && acc.data.data ? acc.data.data.token : "";
    if (!token) return [];
    const r = await httpJson("https://api.gofile.io/contents/" + m[1] + "?wt=4fd6sg89d7s6", {
      timeout: 3500,
      headers: { "User-Agent": UA_DESKTOP, Authorization: "Bearer " + token, Origin: "https://gofile.io", Referer: "https://gofile.io/" }
    });
    const childrenObj = r.data && r.data.data ? (r.data.data.children || {}) : {};
    return Object.keys(childrenObj).map(function (k) { return childrenObj[k]; })
      .filter(function (c) { return c && c.link; })
      .slice(0, 4)
      .map(function (c) {
        return { server: "GoFile", url: c.link, quality: normalizeQuality(c.name || c.link), headers: { "User-Agent": UA_DESKTOP, Cookie: "accountToken=" + token } };
      });
  } catch (_) { return []; }
}

function extractHbPlay(url) {
  const m = String(url).match(/[?&]u=([^&#]+)/i);
  if (!m) return [];
  const dec = unescapeUrl(b64Decode(safeDecode(m[1])));
  return /^https?:\/\//i.test(dec) ? [{ server: "HBPlay", url: dec, quality: normalizeQuality(dec), headers: { "User-Agent": UA_MOBILE } }] : [];
}

async function extractFuckingFast(url) {
  try {
    const r = await httpText(url, { timeout: 3500, headers: { "User-Agent": UA_DESKTOP } });
    const m = r.text.match(/window\.open\(["'](https?:\/\/fuckingfast\.net\/dl\/[^"']+)["']\)/i) || r.text.match(/["'](https?:\/\/fuckingfast\.net\/dl\/[^"']+)["']/i);
    return m ? [{ server: "BuzzServer", url: unescapeUrl(m[1]), quality: "HD", headers: { "User-Agent": UA_DESKTOP, Referer: url } }] : [];
  } catch (_) { return []; }
}

async function extractGDrive(url) {
  const m = String(url).match(/(?:\/d\/|id=)([a-zA-Z0-9_-]{15,})/);
  if (!m) return [];
  const headers = { "User-Agent": UA_MOBILE, Referer: "https://drive.google.com/", Accept: "*/*" };
  return [{ server: "GDrive", url: "https://drive.usercontent.google.com/download?id=" + m[1] + "&export=download&confirm=t", quality: "HD", headers: headers }];
}

async function extractStreamTape(url, referer) {
  try {
    let norm = String(url).replace(/streamtape\.to|streamtape\.net|streamtape\.xyz|shavetape\.cash|strcloud\.link|strtape\.tech|stape\.fun/gi, "streamtape.com");
    norm = norm.replace(/\/v\//i, "/e/");
    const r = await httpText(norm, { timeout: 3800, headers: { "User-Agent": UA_MOBILE, Referer: referer || "https://hindidrama.net/" } });
    const m = r.text.match(/document\.getElementById\(['"](?:no)?robotlink['"]\)\.innerHTML\s*=\s*["']([^"']+)["']\s*\+\s*\(?["']([^"']+)["']\)?\.substring\((\d+)\)(?:\.substring\((\d+)\))?/);
    if (!m) return [];
    let part2 = m[2];
    const s1 = parseInt(m[3], 10) || 0, s2 = parseInt(m[4], 10) || 0;
    if (s1 > 0 && part2.length > s1) part2 = part2.slice(s1);
    if (s2 > 0 && part2.length > s2) part2 = part2.slice(s2);
    let finalUrl = m[1] + part2;
    if (finalUrl.startsWith("//")) finalUrl = "https:" + finalUrl;
    else if (finalUrl.startsWith("/")) finalUrl = "https:/" + finalUrl;
    if (finalUrl.indexOf("stream=1") < 0) finalUrl += (finalUrl.indexOf("?") >= 0 ? "&stream=1" : "?stream=1");
    return [{ server: "StreamTape", url: finalUrl, quality: "HD", headers: { "User-Agent": UA_MOBILE, Referer: norm } }];
  } catch (_) { return []; }
}

async function extractVoe(url, referer) {
  try {
    let r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_MOBILE, Referer: referer || url } });
    let activeUrl = r.url || url;
    const redir = r.text.match(/window\.location\.href\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
    if (redir) {
      activeUrl = unescapeUrl(redir[1]);
      r = await httpText(activeUrl, { timeout: 3800, headers: { "User-Agent": UA_MOBILE, Referer: url } });
    }
    const headers = { "User-Agent": UA_MOBILE, Referer: activeUrl, Origin: getOrigin(activeUrl) };
    const out = [];
    const hlsB64 = (r.text.match(/['"]hls['"]\s*:\s*['"]([A-Za-z0-9+/=]+)['"]/i) || [])[1];
    const mp4B64 = (r.text.match(/['"]mp4['"]\s*:\s*['"]([A-Za-z0-9+/=]+)['"]/i) || [])[1];
    if (hlsB64) { const d = b64Decode(hlsB64); if (/^https?:\/\//i.test(d)) out.push({ server: "Voe HLS", url: d, quality: "1080p", headers: headers }); }
    if (mp4B64) { const d = b64Decode(mp4B64); if (/^https?:\/\//i.test(d)) out.push({ server: "Voe MP4", url: d, quality: "1080p", headers: headers }); }
    if (!out.length) {
      cleanMediaCandidates(r.text, activeUrl).slice(0, 2).forEach(function (u) {
        out.push({ server: "Voe", url: u, quality: normalizeQuality(u), headers: headers });
      });
    }
    return out;
  } catch (_) { return []; }
}

async function extractHubCloud(url, referer, qualityHint) {
  const out = [];
  const seen = {};
  function add(server, mediaUrl, ref, q) {
    const clean = unescapeUrl(mediaUrl);
    if (!/^https?:\/\//i.test(clean) || isBlockedAsset(clean) || seen[clean]) return;
    seen[clean] = 1;
    out.push({ server: server, url: clean, quality: normalizeQuality((q || "") + " " + (qualityHint || "") + " " + clean), headers: { "User-Agent": UA_MOBILE, ...(ref ? { Referer: ref } : {}) } });
  }
  try {
    let r = await httpText(unescapeUrl(url), { timeout: 4200, headers: { "User-Agent": UA_DESKTOP, Accept: "text/html,*/*", Cookie: "xla=s4t", ...(referer ? { Referer: referer } : {}) } });
    let cur = r.url || url;
    let html = r.text;
    if (html.trim().startsWith("{")) {
      const um = html.match(/"(?:u|url|download_url|link)"\s*:\s*"(https?:\/\/[^"]+)"/i);
      if (um) {
        const tgt = unescapeUrl(um[1]);
        if (tgt.indexOf("pixeldrain") >= 0) return extractPixeldrain(tgt);
        add("HubCloud", tgt, cur);
        return out;
      }
    }
    const anchors1 = extractAnchors(html, cur);
    const genAnchor = anchors1.find(function (a) { return /hubcloud\.php|gamerxyt/i.test(a.href); });
    const genRegex = html.match(/(?:href|url)\s*=\s*['"](https?:\/\/[^'"]*(?:hubcloud\.php|gamerxyt)[^'"]*)['"]/i);
    const genHref = genAnchor ? genAnchor.href : (genRegex ? toAbsolute(genRegex[1], cur) : "");
    if (genHref && cur.indexOf("hubcloud.php") < 0 && cur.indexOf("gamerxyt") < 0) {
      try {
        r = await httpText(genHref, { timeout: 4000, headers: { "User-Agent": UA_DESKTOP, Cookie: "xla=s4t", Referer: cur } });
        cur = r.url || genHref;
        html = r.text;
      } catch (_) {}
    }
    const detQ = normalizeQuality(html.slice(0, 1200) + " " + (qualityHint || ""));
    const anchors = extractAnchors(html, cur);
    const subTasks = [];
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      if (isBlockedAsset(a.href)) continue;
      if (a.href.indexOf("r2.cloudflarestorage.com") >= 0 || isDirectPlayableUrl(a.href)) {
        add("HubCloud [" + (a.text || "FSL") + "]", a.href, "", detQ);
      } else if (a.href.indexOf("hbplay.pages.dev") >= 0) {
        extractHbPlay(a.href).forEach(function (x) { out.push(x); });
      } else if (a.href.indexOf("pixeldrain") >= 0 || /pixelserver/i.test(a.text)) {
        extractPixeldrain(a.href).forEach(function (x) { out.push(x); });
      } else if (a.href.indexOf("fuckingfast.net") >= 0 || /buzz\s*server/i.test(a.text)) {
        subTasks.push(extractFuckingFast(a.href));
      } else if (/gpdl\.|pixel\.hubcloud|hubcdn\./i.test(a.href) || /10gbps/i.test(a.text)) {
        subTasks.push(httpText(a.href, { timeout: 3500, headers: { "User-Agent": UA_DESKTOP, Referer: cur } }).then(function (rr) {
          extractAnchors(rr.text, rr.url || a.href).forEach(function (ga) {
            if (/googleusercontent\.com|r2\.cloudflarestorage\.com/i.test(ga.href)) add("HubCloud [10Gbps]", ga.href, "", detQ);
          });
          cleanMediaCandidates(rr.text, rr.url || a.href).slice(0, 2).forEach(function (u) { add("HubCloud [10Gbps]", u, "", detQ); });
        }).catch(function () {}));
      }
    }
    const pxlVar = html.match(/var\s+pxl\s*=\s*["']([^"']+)["']/i);
    if (pxlVar) {
      const pxlAbs = toAbsolute(pxlVar[1], cur);
      if (pxlAbs.indexOf("pixeldrain") >= 0) extractPixeldrain(pxlAbs).forEach(function (x) { out.push(x); });
    }
    cleanMediaCandidates(html, cur).slice(0, 3).forEach(function (u) {
      if (/r2\.cloudflarestorage\.com|googleusercontent\.com/i.test(u)) add("HubCloud [R2]", u, "", detQ);
    });
    await Promise.all(subTasks.slice(0, 4));
  } catch (_) {}
  return out;
}

async function extractGDFlix(url, referer, qualityHint) {
  const out = [];
  const seen = {};
  function add(server, mediaUrl, ref, q) {
    const clean = unescapeUrl(mediaUrl);
    if (!/^https?:\/\//i.test(clean) || isBlockedAsset(clean) || seen[clean]) return;
    seen[clean] = 1;
    out.push({ server: server, url: clean, quality: normalizeQuality((q || "") + " " + (qualityHint || "") + " " + clean), headers: { "User-Agent": UA_DESKTOP, ...(ref ? { Referer: ref } : {}) } });
  }
  try {
    const base = getOrigin(url);
    const latest = await getDynamicBaseUrl("gdflix", base);
    const activeUrl = base && latest && latest !== base ? url.replace(base, latest) : url;
    const r = await httpText(activeUrl, { timeout: 4200, headers: { "User-Agent": UA_DESKTOP, Cookie: "xla=s4t", ...(referer ? { Referer: referer } : {}) } });
    const cur = r.url || activeUrl;
    const html = r.text;
    if (html.trim().startsWith("{")) {
      const um = html.match(/"(?:u|url|download_url|link)"\s*:\s*"(https?:\/\/[^"]+)"/i);
      if (um) {
        const tgt = unescapeUrl(um[1]);
        if (tgt.indexOf("pixeldrain") >= 0) return extractPixeldrain(tgt);
        add("GDFlix [Direct]", tgt, "");
        return out;
      }
    }
    const detQ = normalizeQuality((html.match(/<title>([^<]+)<\/title>/i) || [])[1] + " " + (qualityHint || ""));
    const anchors = extractAnchors(html, cur);
    const subTasks = [];
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      if (isBlockedAsset(a.href) || /\/login|filesgram\.xyz/i.test(a.href)) continue;
      if (/FSL V2|DIRECT DL|DIRECT SERVER|CLOUD DOWNLOAD \[R2\]/i.test(a.text) || isDirectPlayableUrl(a.href)) {
        add("GDFlix [" + (a.text || "Direct") + "]", a.href, "", detQ);
      } else if (a.href.indexOf("pixeldra") >= 0) {
        extractPixeldrain(a.href).forEach(function (x) { out.push(Object.assign({}, x, { quality: detQ })); });
      } else if (/Instant DL/i.test(a.text)) {
        subTasks.push(httpText(a.href, { timeout: 3500, headers: { "User-Agent": UA_DESKTOP, Referer: cur } }).then(function (rr) {
          let loc = getHeader(rr.headers, "location") || rr.url || "";
          if (loc.indexOf("url=") >= 0) loc = safeDecode(loc.split("url=")[1].split("&")[0]);
          if (loc && /^https?:\/\//i.test(loc) && loc.indexOf("gdflix") < 0) add("GDFlix [Instant DL]", loc, "", detQ);
          const gm = rr.text.match(/https?:\/\/video-downloads\.googleusercontent\.com\/[^\s"'<>]+/i);
          if (gm) add("GDFlix [Instant DL]", gm[0], "", detQ);
        }).catch(function () {}));
      } else if (/FAST CLOUD/i.test(a.text) || a.href.indexOf("/cloud/") >= 0) {
        subTasks.push(httpText(a.href, { timeout: 3500, headers: { "User-Agent": UA_DESKTOP, Referer: cur } }).then(function (rr) {
          if (rr.text.trim().startsWith("{")) {
            const um = rr.text.match(/"(?:u|url|download_url|link)"\s*:\s*"(https?:\/\/[^"]+)"/i);
            if (um) add("GDFlix [Fast Cloud]", um[1], "", detQ);
            return;
          }
          extractAnchors(rr.text, rr.url || a.href).forEach(function (ca) {
            if (ca.href.indexOf("gdflix") < 0 && /workers\.dev|googleusercontent\.com|r2\.dev/i.test(ca.href)) add("GDFlix [Fast Cloud]", ca.href, "", detQ);
          });
        }).catch(function () {}));
      } else if (/GoFile/i.test(a.text)) {
        subTasks.push(httpText(a.href, { timeout: 3500, headers: { "User-Agent": UA_DESKTOP, Referer: cur } }).then(async function (rr) {
          const gf = extractAnchors(rr.text, rr.url || a.href).find(function (ca) { return ca.href.indexOf("gofile.io") >= 0; });
          if (gf) (await extractGoFile(gf.href)).forEach(function (x) { out.push(x); });
        }).catch(function () {}));
      }
    }
    await Promise.all(subTasks.slice(0, 5));
  } catch (_) {}
  return out;
}

async function extractDLInstant(url, referer) {
  const out = [];
  try {
    const r = await httpText(url, { timeout: 4000, headers: { "User-Agent": UA_DESKTOP, Referer: referer || url } });
    const finalUrl = r.url || url;
    const html = r.text;
    const baseHost = getOrigin(finalUrl);
    cleanMediaCandidates(html, finalUrl).forEach(function (u) {
      if (/googleusercontent\.com|r2\.cloudflarestorage\.com/i.test(u)) out.push({ server: "DLInstant", url: u, quality: normalizeQuality(html), headers: { "User-Agent": UA_DESKTOP } });
    });
    const token = (html.match(/"t"\s*:\s*"([^"]+)"/) || html.match(/(?:token|id|code|key|hash)\s*[:=]\s*['"]([a-zA-Z0-9_-]{6,})['"]/) || [])[1];
    const apiPath = (html.match(/"api"\s*:\s*"([^"]+)"/) || [])[1] || "/api.php";
    if (token && baseHost) {
      const rr = await httpText(baseHost + apiPath + "?a=prepare&t=" + encodeURIComponent(token), { timeout: 3500, headers: { "User-Agent": UA_DESKTOP, Referer: finalUrl } });
      const um = rr.text.match(/"(?:url|download_url|link)"\s*:\s*"(https?:[^"]+)"/i);
      const nm = rr.text.match(/"name"\s*:\s*"([^"]+)"/i);
      if (um) out.push({ server: "DLInstant [10Gbps]", url: unescapeUrl(um[1]), quality: normalizeQuality((nm ? nm[1] : "") || html), headers: { "User-Agent": UA_DESKTOP, Referer: finalUrl } });
    }
  } catch (_) {}
  return out;
}

async function extractMultiCloud(url, referer, depth) {
  if (depth > 2) return [];
  const out = [];
  try {
    if (url.indexOf("/watch/") >= 0) {
      const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_DESKTOP, Referer: referer || url } });
      const q = normalizeQuality((r.text.match(/<title>(.*?)<\/title>/i) || [])[1] || "");
      const s1 = (r.text.match(/const\s+streamSrc1\s*=\s*"([^"]+)"/) || [])[1];
      const s2 = (r.text.match(/const\s+streamSrc2\s*=\s*"([^"]+)"/) || [])[1];
      if (s1) out.push({ server: "MultiCloud [S1]", url: unescapeUrl(s1), quality: q, headers: { "User-Agent": UA_DESKTOP, Referer: url } });
      if (s2 && s2 !== s1) out.push({ server: "MultiCloud [S2]", url: unescapeUrl(s2), quality: q, headers: { "User-Agent": UA_DESKTOP, Referer: url } });
      return out;
    }
    if (/reqinstant\.|dlinstant\./i.test(url)) return extractDLInstant(url, referer);
    const r = await httpText(url, { timeout: 4000, headers: { "User-Agent": UA_DESKTOP, Referer: referer || url } });
    const q = normalizeQuality((r.text.match(/file-icon-name[^>]*>([^<]+)</i) || [])[1] || "");
    const anchors = extractAnchors(r.text, r.url || url);
    const subTasks = [];
    for (let i = 0; i < anchors.length; i++) {
      const h = anchors[i].href;
      if (!h || h === url || isBlockedAsset(h)) continue;
      if (h.indexOf("/watch/") >= 0) subTasks.push(extractMultiCloud(h, url, depth + 1));
      else if (h.indexOf("multidownload.") >= 0) out.push({ server: "MultiCloud [R2]", url: h, quality: q, headers: { "User-Agent": UA_DESKTOP, Referer: url } });
      else if (/reqinstant\.|dlinstant\./i.test(h)) subTasks.push(extractDLInstant(h, url));
      else if (/gdflix|gdlink/i.test(h)) subTasks.push(extractGDFlix(h, url, q));
      else if (/hubcloud|gamerxyt/i.test(h)) subTasks.push(extractHubCloud(h, url, q));
      else if (h.indexOf("pixeldrain") >= 0) extractPixeldrain(h).forEach(function (x) { out.push(x); });
      else if (h.indexOf("fuckingfast") >= 0) subTasks.push(extractFuckingFast(h));
      else if (/googleusercontent\.com|r2\.cloudflarestorage\.com/i.test(h)) out.push({ server: "MultiCloud [Direct]", url: h, quality: q, headers: { "User-Agent": UA_DESKTOP } });
    }
    const batches = await Promise.all(subTasks.slice(0, 6));
    batches.forEach(function (b) { if (Array.isArray(b)) b.forEach(function (x) { out.push(x); }); });
  } catch (_) {}
  return out;
}

async function extractHowBlogs(url, referer) {
  try {
    const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_DESKTOP, Referer: referer || url } });
    const seen = {};
    const targets = extractAnchors(r.text, r.url || url).map(function (a) { return a.href; }).filter(function (h) {
      if (!h || h.indexOf("howblogs.xyz") >= 0 || isBlockedAsset(h) || seen[h]) return false;
      seen[h] = 1; return true;
    }).slice(0, 5);
    const batches = await Promise.all(targets.map(function (t) { return resolveExtractorUrls(t, url, 1, ""); }));
    return [].concat.apply([], batches);
  } catch (_) { return []; }
}

async function extractSendNow(url, referer) {
  try {
    const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_DESKTOP, Referer: referer || "https://send.now/" } });
    const q = normalizeQuality(r.text);
    return cleanMediaCandidates(r.text, r.url || url).slice(0, 3).map(function (u) {
      return { server: "SendNow", url: u, quality: q, headers: { "User-Agent": UA_DESKTOP, Referer: url } };
    });
  } catch (_) { return []; }
}

async function extractVikingFile(url, referer) {
  try {
    const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_DESKTOP, Referer: referer || "https://vikingfile.com/" } });
    const a = extractAnchors(r.text, r.url || url).find(function (x) { return /download-link/i.test(x.attrs) || isDirectPlayableUrl(x.href); });
    const v = extractVideoSources(r.text, r.url || url)[0];
    const direct = a ? a.href : v;
    if (!direct) return [];
    const fn = (r.text.match(/id=["']filename["'][^>]*>([^<]+)</i) || [])[1] || "";
    return [{ server: "VikingFile", url: direct, quality: normalizeQuality(fn || direct), headers: { "User-Agent": UA_DESKTOP, Referer: url } }];
  } catch (_) { return []; }
}

async function extractBuzzheavier(url, referer) {
  try {
    const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_DESKTOP, Referer: referer || "https://buzzheavier.com/" } });
    const hx = (r.text.match(/hx-get\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!hx) return [];
    const hxUrl = toAbsolute(hx, r.url || url);
    const rr = await httpText(hxUrl, { timeout: 3500, headers: { "User-Agent": UA_DESKTOP, "HX-Request": "true", "HX-Current-URL": url, Referer: url } });
    const finalUrl = getHeader(rr.headers, "hx-redirect") || getHeader(rr.headers, "location") || (isDirectPlayableUrl(rr.url) ? rr.url : "");
    return finalUrl ? [{ server: "Buzzheavier", url: toAbsolute(finalUrl, url), quality: normalizeQuality(r.text.slice(0, 600)), headers: { "User-Agent": UA_DESKTOP, Referer: url } }] : [];
  } catch (_) { return []; }
}

async function extractKMCloud(url, referer, depth) {
  if (depth > 2) return [];
  const out = [];
  try {
    const r = await httpText(url, { timeout: 4000, headers: { "User-Agent": UA_DESKTOP, Referer: referer || url } });
    const cur = r.url || url;
    const q = normalizeQuality((r.text.match(/download-title[^>]*>([^<]+)</i) || [])[1] || "");
    cleanMediaCandidates(r.text, cur).slice(0, 3).forEach(function (u) {
      out.push({ server: u.indexOf("r2.dev") >= 0 ? "KMCloud [R2]" : "KMCloud", url: u, quality: q, headers: { "User-Agent": UA_DESKTOP, Referer: cur } });
    });
    const seen = {};
    const cands = [];
    const allLinks = extractAnchors(r.text, cur).map(function (a) { return a.href; }).concat(extractIframes(r.text, cur));
    for (let i = 0; i < allLinks.length; i++) {
      const h = allLinks[i];
      if (!h || h === cur || isBlockedAsset(h) || seen[h]) continue;
      if (/\/go\/|\/d\/|skydrop|kmcloud|send\.now|vikingfile|gofile|buzzheavier|bzzhr|pixeldrain|hubcloud|gdflix/i.test(h)) {
        seen[h] = 1; cands.push(h);
      }
    }
    const batches = await Promise.all(cands.slice(0, 5).map(function (h) {
      if (h.indexOf("send.now") >= 0) return extractSendNow(h, cur);
      if (h.indexOf("vikingfile") >= 0) return extractVikingFile(h, cur);
      if (h.indexOf("gofile.io") >= 0) return extractGoFile(h);
      if (/buzzheavier|bzzhr\.co/i.test(h)) return extractBuzzheavier(h, cur);
      if (h.indexOf("pixeldrain") >= 0) return Promise.resolve(extractPixeldrain(h));
      if (/hubcloud|gamerxyt/i.test(h)) return extractHubCloud(h, cur, q);
      if (/gdflix|gdlink/i.test(h)) return extractGDFlix(h, cur, q);
      if (/kmcloud|skydrop/i.test(h) && depth < 2) return extractKMCloud(h, cur, depth + 1);
      return Promise.resolve([]);
    }));
    batches.forEach(function (b) { b.forEach(function (x) { out.push(x); }); });
  } catch (_) {}
  return out;
}

async function extractMCloud(url, referer) {
  const out = [];
  try {
    const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_DESKTOP, Referer: referer || url } });
    const base = (r.text.match(/data-minute-base-url\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (base) {
      const mm = String(new Date().getMinutes()).padStart(2, "0");
      const fsl = unescapeUrl(base + "1" + mm);
      if (/^https?:\/\//i.test(fsl)) out.push({ server: "mCloud [FSL]", url: fsl, quality: "1080p", headers: { "User-Agent": UA_DESKTOP } });
    }
    extractAnchors(r.text, r.url || url).forEach(function (a) {
      if (a.href.indexOf("pixeldrain") >= 0) extractPixeldrain(a.href).forEach(function (x) { out.push(x); });
      else if (isDirectPlayableUrl(a.href)) out.push({ server: "mCloud", url: a.href, quality: "1080p", headers: { "User-Agent": UA_DESKTOP, Referer: url } });
    });
  } catch (_) {}
  return out;
}

async function extractVegaDrive(url, referer) {
  const out = [];
  try {
    const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_DESKTOP, Referer: referer || url } });
    const cur = r.url || url;
    const origin = getOrigin(cur);
    const fid = (r.text.match(/\/api\/file\/([A-Za-z0-9_-]+)/) || [])[1];
    if (fid && origin) {
      try {
        const aj = await httpJson(origin + "/api/file/" + fid, { timeout: 3000, headers: { "User-Agent": UA_DESKTOP, Referer: cur } });
        const dUrl = aj.data && (aj.data.downloadUrl || aj.data.url || aj.data.link);
        if (dUrl) out.push({ server: "VegaDrive [API]", url: toAbsolute(dUrl, origin), quality: "1080p", headers: { "User-Agent": UA_DESKTOP, Referer: cur } });
      } catch (_) {}
    }
    const subTasks = [];
    extractAnchors(r.text, cur).forEach(function (a) {
      if (a.href.indexOf("gofile.io") >= 0) subTasks.push(extractGoFile(a.href));
      else if (a.href.indexOf("vikingfile") >= 0) subTasks.push(extractVikingFile(a.href, cur));
      else if (/buzzheavier|bzzhr\.co/i.test(a.href)) subTasks.push(extractBuzzheavier(a.href, cur));
      else if (a.href.indexOf("skydrop") >= 0 || isDirectPlayableUrl(a.href)) out.push({ server: "VegaDrive", url: a.href, quality: "1080p", headers: { "User-Agent": UA_DESKTOP, Referer: cur } });
    });
    const batches = await Promise.all(subTasks.slice(0, 4));
    batches.forEach(function (b) { b.forEach(function (x) { out.push(x); }); });
  } catch (_) {}
  return out;
}

async function extractDotflix(url, referer) {
  const out = [];
  try {
    const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_DESKTOP, Referer: referer || url } });
    const cur = r.url || url;
    const origin = getOrigin(cur);
    const code = (r.text.match(/sharingCode\s*[:=]\s*["']([a-fA-F0-9]+)["']/) || [])[1];
    const proof = (cur.match(/[?&]proof=([A-Za-z0-9_%-]+)/) || r.text.match(/proof\s*[:=]\s*["']([A-Za-z0-9_%-]+)["']/) || [])[1];
    if (code && origin) {
      const ep = proof ? (origin + "/api/extract-download?proof=" + proof) : (origin + "/api/extract-download");
      const aj = await httpJson(ep, { method: "POST", timeout: 3500, body: JSON.stringify({ sharingCode: code }), headers: { "User-Agent": UA_DESKTOP, Origin: origin, Referer: cur, "Content-Type": "application/json" } });
      const d = aj.data || {};
      const dUrl = d.downloadUrl || d.url || d.link;
      if (dUrl) out.push({ server: "DOTFLIX", url: toAbsolute(dUrl, origin), quality: "1080p", headers: { "User-Agent": UA_DESKTOP, Referer: cur } });
      (d.mirrors || d.servers || []).forEach(function (m) {
        if (m && m.url) out.push({ server: "DOTFLIX [" + (m.name || "Mirror") + "]", url: toAbsolute(m.url, origin), quality: "1080p", headers: { "User-Agent": UA_DESKTOP, Referer: cur } });
      });
    }
  } catch (_) {}
  return out;
}

async function extractOMDrive(url, referer) {
  const out = [];
  try {
    const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_MOBILE, Referer: referer || "https://v6.olamovies.mov/" } });
    const origin = getOrigin(url) || "https://drive.olamovies.download";
    const fid = (url.split("/file/")[1] || "").split(/[?#]/)[0].trim();
    const fn = (r.text.match(/"fileName"\s*:\s*"([^"]+)"/) || [])[1] || "";
    const fs = parseFloat((r.text.match(/"fileSize"\s*:\s*([0-9.]+)/) || [])[1] || "0") || 0;
    if (fid) {
      try {
        const pr = await httpText(origin + "/api/file/cloud/progress", {
          method: "POST", timeout: 3500,
          body: JSON.stringify({ fileId: fid, fileSize: fs, fileName: fn }),
          headers: { "User-Agent": UA_MOBILE, Referer: url, Origin: origin, "Content-Type": "application/json" }
        });
        cleanMediaCandidates(pr.text, url).slice(0, 2).forEach(function (u) {
          out.push({ server: "OMDrive [Cloud]", url: u, quality: normalizeQuality(fn || u), headers: { "User-Agent": UA_MOBILE, Referer: url } });
        });
      } catch (_) {}
    }
    cleanMediaCandidates(r.text, url).slice(0, 2).forEach(function (u) {
      out.push({ server: "OMDrive", url: u, quality: normalizeQuality(fn || u), headers: { "User-Agent": UA_MOBILE, Referer: url } });
    });
  } catch (_) {}
  return out;
}

async function extractXCloud(url, referer) {
  const out = [];
  const seen = {};
  function add(server, u, ref) {
    const clean = unescapeUrl(u);
    if (!/^https?:\/\//i.test(clean) || isBlockedAsset(clean) || seen[clean]) return;
    seen[clean] = 1;
    out.push({ server: server, url: clean, quality: normalizeQuality(clean), headers: { "User-Agent": UA_MOBILE, Accept: "*/*", Referer: ref || "https://stream.xcloud1.lol/", Origin: getOrigin(ref || "https://stream.xcloud1.lol/") } });
  }
  try {
    if (/\.workers\.dev\/(?:hls|m3u8)\/|\.m3u8(?:\?|$)/i.test(url)) { add("XCloud HLS", url, referer || "https://stream.xcloud1.lol/"); return out; }
    const mediaId = url.split("?")[0].split("#")[0].replace(/\/+$/, "").split("/").pop().replace(/^stream_/, "");
    const pages = [];
    if (mediaId && mediaId.length >= 6) { pages.push("https://stream.xcloud1.lol/" + mediaId, "https://xcloud.tattoo/stream_" + mediaId); }
    pages.push(url);
    await Promise.all(pages.slice(0, 3).map(async function (pUrl) {
      try {
        const r = await httpText(pUrl, { timeout: 3800, headers: { "User-Agent": UA_MOBILE, Referer: "https://xcloud.tattoo/" } });
        const html = unescapeUrl(r.text);
        const cur = r.url || pUrl;
        const wds = (html.match(/https?:\/\/[a-zA-Z0-9.-]+\.workers\.dev/gi) || []).map(function (d) { return d.replace(/\/+$/, ""); });
        ["hlsUrl", "photosHlsUrl", "HLS_URL", "PHOTOS_HLS_URL"].forEach(function (k) {
          const val = (html.match(new RegExp("[\"']?" + k + "[\"']?\\s*[:=]\\s*[\"']([^\"']+)[\"']", "i")) || [])[1];
          if (!val || val === "null") return;
          if (/^https?:\/\//i.test(val)) add("XCloud HLS", val, cur);
          else if (/^\/(?:hls|m3u8)\//i.test(val)) wds.slice(0, 3).forEach(function (wd) { add("XCloud HLS", wd + val, cur); });
        });
        (html.match(/https?:\/\/[a-zA-Z0-9.-]+\.workers\.dev\/(?:hls|m3u8)\/[^\s"'<>]+/gi) || []).slice(0, 3).forEach(function (h) { add("XCloud HLS", h, cur); });
        cleanMediaCandidates(html, cur).slice(0, 3).forEach(function (u) { add("XCloud", u, cur); });
        [["primaryUrl", "XCloud S1"], ["wasabiUrl", "XCloud S2"]].forEach(function (pair) {
          const v = (html.match(new RegExp("[\"']?" + pair[0] + "[\"']?\\s*[:=]\\s*[\"'](https?:\\/\\/[^\"']+)[\"']", "i")) || [])[1];
          if (v) add(pair[1], v, cur);
        });
      } catch (_) {}
    }));
  } catch (_) {}
  return out;
}

async function extractTeraBox(url, referer) {
  const out = [];
  const seen = {};
  try {
    const surl = (url.match(/[?&]surl=([^&#]+)/i) || [])[1];
    const headers = { "User-Agent": UA_MOBILE, Accept: "application/json, text/plain, */*", Referer: url };
    if (surl) {
      const apis = [
        "https://www.1024tera.com/api/shorturlinfo?surl=" + encodeURIComponent(surl) + "&root=1",
        "https://www.1024tera.com/share/list?shorturl=" + encodeURIComponent(surl) + "&root=1&page=1&num=20"
      ];
      for (let i = 0; i < apis.length; i++) {
        try {
          const r = await httpText(apis[i], { timeout: 3500, headers: headers });
          const re = /"(?:dlink|fast_dlink|stream_url|url)"\s*:\s*"(https?:[^"]+)"/gi;
          let m;
          while ((m = re.exec(r.text)) && out.length < 3) {
            const u = unescapeUrl(m[1]);
            if (/^https?:\/\//i.test(u) && !seen[u]) { seen[u] = 1; out.push({ server: "TeraBox Direct", url: u, quality: "HD", headers: headers }); }
          }
          if (out.length) return out;
        } catch (_) {}
      }
    }
    const rr = await httpText(url, { timeout: 3500, headers: { "User-Agent": UA_MOBILE, Referer: referer || url } });
    cleanMediaCandidates(rr.text, url).slice(0, 2).forEach(function (u) {
      if (!seen[u]) { seen[u] = 1; out.push({ server: "TeraBox", url: u, quality: "HD", headers: headers }); }
    });
  } catch (_) {}
  return out;
}

async function extractRavokBuzz(url, referer) {
  const out = [];
  const ref = referer || "https://toonplay.in/";
  try {
    const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_MOBILE, Referer: ref } });
    const origin = getOrigin(url) || "https://ravok.buzz";
    cleanMediaCandidates(r.text, url).slice(0, 3).forEach(function (u) {
      out.push({ server: "RavokBuzz", url: u, quality: normalizeQuality(u), headers: { "User-Agent": UA_MOBILE, Referer: origin + "/", Origin: origin } });
    });
    if (!out.length) {
      const hash = (url.split("/video/")[1] || "").split(/[?#]/)[0].replace(/\/+$/, "");
      if (hash) {
        const pr = await httpJson(origin + "/player/index.php?data=" + encodeURIComponent(hash) + "&do=getVideo", {
          method: "POST", timeout: 3800,
          body: "hash=" + encodeURIComponent(hash) + "&r=" + encodeURIComponent(ref),
          headers: { "User-Agent": UA_MOBILE, Referer: url, Origin: origin, "X-Requested-With": "XMLHttpRequest", "Content-Type": "application/x-www-form-urlencoded" }
        });
        if (pr.data && typeof pr.data === "object") {
          ["videoSource", "securedLink", "file", "url", "hls"].forEach(function (k) {
            const v = pr.data[k];
            if (typeof v === "string" && /^https?:\/\//i.test(v)) out.push({ server: "RavokBuzz", url: unescapeUrl(v), quality: "HD", headers: { "User-Agent": UA_MOBILE, Referer: origin + "/", Origin: origin } });
          });
        }
        cleanMediaCandidates(pr.text || "", url).slice(0, 2).forEach(function (u) {
          out.push({ server: "RavokBuzz", url: u, quality: "HD", headers: { "User-Agent": UA_MOBILE, Referer: origin + "/", Origin: origin } });
        });
      }
    }
  } catch (_) {}
  return out;
}

async function extractGenericEmbed(url, referer, hostName, depth) {
  if (depth > 2) return [];
  try {
    const origin = getOrigin(url);
    const r = await httpText(url, { timeout: 3800, headers: { "User-Agent": UA_MOBILE, Referer: referer || (origin + "/") } });
    const cur = r.url || url;
    const ct = getHeader(r.headers, "content-type").toLowerCase();
    if (ct.indexOf("video/") === 0 || ct.indexOf("mpegurl") >= 0 || ct.indexOf("dash+xml") >= 0 || isDirectPlayableUrl(cur)) {
      return [{ server: hostName, url: cur, quality: normalizeQuality(cur), headers: { "User-Agent": UA_MOBILE, Referer: referer || url } }];
    }
    const combined = r.text + "\n" + unpackBase64Chunks(r.text);
    const media = cleanMediaCandidates(combined, cur);
    if (media.length) {
      return media.slice(0, 3).map(function (u) {
        return { server: hostName, url: u, quality: normalizeQuality(u), headers: { "User-Agent": UA_MOBILE, Referer: getOrigin(cur) + "/", Origin: getOrigin(cur) } };
      });
    }
    const jsRedir = (r.text.match(/(?:window\.location(?:\.href|\.replace)?|location\.href)\s*(?:=|\()\s*['"]([^'"]+)['"]/i) || [])[1];
    if (jsRedir) {
      const next = toAbsolute(jsRedir, cur);
      if (next && next !== cur && !isBlockedAsset(next)) return resolveExtractorUrls(next, cur, depth + 1, "");
    }
    const vSrc = extractVideoSources(r.text, cur)[0];
    if (vSrc && !isBlockedAsset(vSrc)) return [{ server: hostName, url: vSrc, quality: normalizeQuality(vSrc), headers: { "User-Agent": UA_MOBILE, Referer: cur } }];

    if (depth < 2) {
      const seen = {};
      const btnLinks = extractAnchors(r.text, cur).map(function (a) { return a.href; }).filter(function (h) {
        if (!h || h === cur || h === url || isBlockedAsset(h) || seen[h]) return false;
        if (/hubcloud|gamerxyt|gdflix|gdlink|multicloud|dlinstant|reqinstant|pixeldrain|gofile|hbplay|fuckingfast|goflix|send\.now|vikingfile|buzzheavier|bzzhr|xcloud|terabox|1024tera|googleusercontent|r2\.dev|r2\.cloudflarestorage|workers\.dev|streamtape|voe\./i.test(h)) {
          seen[h] = 1; return true;
        }
        return false;
      }).slice(0, 4);
      if (btnLinks.length) {
        const sub = await Promise.all(btnLinks.map(function (b) { return resolveExtractorUrls(b, cur, depth + 1, ""); }));
        const flat = [].concat.apply([], sub).filter(function (x) { return x && x.url; });
        if (flat.length) return flat;
      }
      const iframe = extractIframes(r.text, cur).find(function (u) { return !isBlockedAsset(u) && !/google|facebook|disqus|recaptcha|ads/i.test(u); });
      if (iframe) return resolveExtractorUrls(iframe, cur, depth + 1, "");
    }
  } catch (_) {}
  return [];
}

async function resolveExtractorUrls(hostUrl, referer, depth, qualityHint) {
  if (!hostUrl || (depth || 0) > 3 || isBlockedAsset(hostUrl)) return [];
  const url = unescapeUrl(hostUrl);
  if (isDirectPlayableUrl(url)) {
    return [{ server: detectHost(url), url: url, quality: normalizeQuality((qualityHint || "") + " " + url), headers: { "User-Agent": UA_MOBILE, ...(referer ? { Referer: referer } : {}) } }];
  }
  if (url.indexOf("sohojgyan.com") >= 0 || /[?&]code=/.test(url)) {
    const unwrapped = await decodeSafelink(url, referer);
    if (unwrapped && unwrapped !== url) return resolveExtractorUrls(unwrapped, url, (depth || 0) + 1, qualityHint);
  }
  const host = detectHost(url);
  const d = depth || 0;
  switch (host) {
    case "Pixeldrain": return extractPixeldrain(url);
    case "GoFile": return extractGoFile(url);
    case "HBPlay": return extractHbPlay(url);
    case "BuzzServer": return extractFuckingFast(url);
    case "GoFlix": return extractGenericEmbed(url, referer, "GoFlix", d);
    case "GDrive": return extractGDrive(url);
    case "StreamTape": return extractStreamTape(url, referer);
    case "Voe": return extractVoe(url, referer);
    case "HubCloud": return extractHubCloud(url, referer, qualityHint);
    case "GDFlix": return extractGDFlix(url, referer, qualityHint);
    case "MultiCloud": return extractMultiCloud(url, referer, d);
    case "DLInstant": return extractDLInstant(url, referer);
    case "HowBlogs": return extractHowBlogs(url, referer);
    case "KMCloud": return extractKMCloud(url, referer, d);
    case "SendNow": return extractSendNow(url, referer);
    case "VikingFile": return extractVikingFile(url, referer);
    case "Buzzheavier": return extractBuzzheavier(url, referer);
    case "mCloud": return extractMCloud(url, referer);
    case "VegaDrive": return extractVegaDrive(url, referer);
    case "DOTFLIX": return extractDotflix(url, referer);
    case "OMDrive": return extractOMDrive(url, referer);
    case "XCloud": return extractXCloud(url, referer);
    case "TeraBox": return extractTeraBox(url, referer);
    case "RavokBuzz": return extractRavokBuzz(url, referer);
    case "FlixCloud": return extractGenericEmbed(url, referer, "FlixCloud", d);
    case "AbyssPlayer": return extractGenericEmbed(url, referer, "AbyssPlayer", d);
    default: return extractGenericEmbed(url, referer, host, d);
  }
}


// =========================================================================
// TMDB + Cinemeta Metadata Resolver (title, year, imdbId, tmdbId, altTitles)
// =========================================================================

function extractAltTitles(data, primaryTitle) {
  const alts = [];
  function push(v) {
    const t = String(v || "").trim();
    if (t && t.toLowerCase() !== String(primaryTitle || "").toLowerCase() && alts.indexOf(t) < 0) alts.push(t);
  }
  push(data && data.original_title);
  push(data && data.original_name);
  const altArr = (data && data.alternative_titles && (data.alternative_titles.titles || data.alternative_titles.results)) || [];
  for (let i = 0; i < altArr.length; i++) {
    if (["US", "GB", "IN"].indexOf(altArr[i].iso_3166_1) >= 0) push(altArr[i].title);
  }
  const trans = (data && data.translations && data.translations.translations) || [];
  for (let i = 0; i < trans.length; i++) {
    if (trans[i].iso_639_1 === "en" && trans[i].data) push(trans[i].data.title || trans[i].data.name);
  }
  return alts.slice(0, 5);
}

async function resolveMeta(rawId, rawType) {
  const idStr = safeDecode(rawId);
  let tmdbId = "";
  let imdbId = "";
  const isSeries = rawType === "tv" || rawType === "series";
  const normType = isSeries ? "series" : "movie";

  if (/^\d+$/.test(idStr)) {
    tmdbId = idStr;
  } else if (/^tt\d+/i.test(idStr)) {
    imdbId = idStr.split(":")[0];
  } else {
    const tm = idStr.match(/^tmdb:(?:(?:movie|series|tv):)?(\d+)/i);
    if (tm) tmdbId = tm[1];
  }

  let title = "";
  let year = "";
  let altTitles = [];

  if (tmdbId) {
    const paths = isSeries ? ["tv", "movie"] : ["movie", "tv"];
    for (let i = 0; i < paths.length; i++) {
      try {
        const r = await httpJson("https://api.themoviedb.org/3/" + paths[i] + "/" + tmdbId + "?api_key=" + TMDB_API_KEY + "&append_to_response=external_ids,alternative_titles,translations", { timeout: 4500 });
        if (r.data && (r.data.title || r.data.name)) {
          title = r.data.title || r.data.name;
          year = String(r.data.release_date || r.data.first_air_date || "").slice(0, 4);
          imdbId = r.data.imdb_id || (r.data.external_ids && r.data.external_ids.imdb_id) || imdbId;
          altTitles = extractAltTitles(r.data, title);
          break;
        }
        if (r.status !== 404) break;
      } catch (_) {}
    }
    if (!title) {
      try {
        const wr = await httpText("https://www.themoviedb.org/" + (isSeries ? "tv" : "movie") + "/" + tmdbId, {
          timeout: 3800,
          headers: { "User-Agent": UA_DESKTOP, "Accept-Language": "en-US,en;q=0.9" }
        });
        const tTag = (wr.text.match(/<title>([^<]+)<\/title>/i) || [])[1] || "";
        const og = (wr.text.match(/property=["']og:title["'][^>]+content=["']([^"']+)["']/i) || [])[1] || "";
        const cleaned = tTag.replace(/\s*[—–-]\s*The Movie Database.*$/i, "").trim();
        year = (cleaned.match(/\((\d{4})\)/) || [])[1] || "";
        title = decodeEntities(og || cleaned.replace(/\(\d{4}\)/g, "")).trim();
        imdbId = (wr.text.match(/imdb\.com\/title\/(tt\d+)/i) || [])[1] || imdbId;
      } catch (_) {}
    }
  } else if (imdbId) {
    const both = await Promise.all([
      httpJson(CINEMETA_BASE + "/meta/" + normType + "/" + imdbId + ".json", { timeout: 3800 }).catch(function () { return null; }),
      httpJson("https://api.themoviedb.org/3/find/" + imdbId + "?api_key=" + TMDB_API_KEY + "&external_source=imdb_id", { timeout: 4000 }).catch(function () { return null; })
    ]);
    const cm = both[0] && both[0].data && both[0].data.meta;
    if (cm) {
      title = cm.name || "";
      year = String(cm.releaseInfo || cm.year || "").slice(0, 4);
    }
    const fd = both[1] && both[1].data;
    if (fd) {
      const hit = (isSeries ? fd.tv_results : fd.movie_results) && (isSeries ? fd.tv_results[0] : fd.movie_results[0]);
      if (hit && hit.id) {
        tmdbId = String(hit.id);
        if (!title) title = hit.title || hit.name || "";
        if (!year) year = String(hit.release_date || hit.first_air_date || "").slice(0, 4);
      }
    }
  }

  return { tmdbId: tmdbId, imdbId: imdbId, title: title, year: year, altTitles: altTitles, type: normType };
}

// =========================================================================
// TIER 1 — Direct APIs (Castle, NetMirror, FlixQuest v2, VixSrc, Sflix,
// RKMovies, MovieBox, MX Player, PlayDramaFlix, ToonPlay, Play4u, DashReels,
// YouTube Movies, AniVortex)
// =========================================================================

// 1. NetMirror / Nalanda (net27.cc / net79.cc)
async function provNetMirror(ctx) {
  if (!ctx.tmdbId) return [];
  const bases = ["https://net27.cc", "https://net79.cc"];
  const hdrs = { "User-Agent": UA_MOBILE, Accept: "application/json" };
  const sHdrs = { Referer: "https://videodownloader.site/", "User-Agent": UA_MOBILE };
  const out = [];
  const seen = {};
  await Promise.all(bases.map(async function (base) {
    try {
      const ep = ctx.type === "series"
        ? (base + "/api/embed-tmdb/" + ctx.tmdbId + "?type=tv&s=" + ctx.season + "&e=" + ctx.episode)
        : (base + "/api/embed-tmdb/" + ctx.tmdbId);
      const r = await httpJson(ep, { timeout: 4000, headers: hdrs });
      const d = r.data;
      if (!d || !d.ok) return;
      const arr = Array.isArray(d.streams) ? d.streams.slice().sort(function (a, b) { return (Number(b.resolution) || 0) - (Number(a.resolution) || 0); }) : [];
      arr.forEach(function (s) {
        if (!s || !/^https?:\/\//i.test(s.url || "") || seen[s.url]) return;
        seen[s.url] = 1;
        const lang = s.language || s.lang || s.audio || "MULTI";
        out.push({ provider: "NetMirror", server: "NetMirror • " + (shortLangTag(lang) || "MULTI"), quality: normalizeQuality(String(s.resolution || "720p")), info: lang + " • " + (s.url.indexOf(".m3u8") >= 0 ? "HLS" : "MP4"), url: s.url, headers: sHdrs, matchScore: 100, matchedTitle: ctx.title });
      });
      [["MP4", d.mp4], ["HLS", d.fallbackHls]].forEach(function (pair) {
        if (!pair[1]) return;
        const u = pair[1].startsWith("/") ? (base + pair[1]) : pair[1];
        if (!/^https?:\/\//i.test(u) || seen[u]) return;
        seen[u] = 1;
        out.push({ provider: "NetMirror", server: "NetMirror • " + pair[0], quality: normalizeQuality(String(d.resolution || "720p")), info: "MULTI • " + pair[0], url: u, headers: sHdrs, matchScore: 100, matchedTitle: ctx.title });
      });
    } catch (_) {}
  }));
  return out;
}

// 2. FlixQuest Scraper v2 (all enabled providers)
const FQ_ALIAS = { movy: "Zeila", cinejoy: "Abyssinia", vidup: "Gura", aethoflix: "Karamara", reelix: "Entoto", animekai: "Lalibela", animeyy: "Magdala", animepahe: "Maychew", stellar: "Debre", viv: "Kaffa", asiaflix: "Adulis", aether: "Yeha", kisskh: "Chelenqo", yoturkish: "Sebastopol", metemma: "Metemma" };
const FQ_LANG = { aethoflix: "HI", movy: "EN", cinejoy: "EN", vidup: "EN", reelix: "EN", animekai: "JA", animeyy: "JA", animepahe: "JA", asiaflix: "KO", kisskh: "KO", yoturkish: "TR" };
let fqProvCache = { list: null, exp: 0 };

async function provFlixQuest(ctx) {
  if (!ctx.tmdbId) return [];
  const root = "https://scraper.flix.quest/api/v2";
  if (!fqProvCache.list || Date.now() > fqProvCache.exp) {
    try {
      const r = await httpJson(root + "/providers", { timeout: 3000 });
      const arr = r.data && r.data.success && Array.isArray(r.data.providers) ? r.data.providers : [];
      const list = arr.filter(function (p) { return p && p.enabled && p.id; }).map(function (p) {
        return { id: String(p.id).trim(), label: String(p.alias || FQ_ALIAS[String(p.id).toLowerCase()] || p.name || p.id).trim() };
      });
      if (list.length) fqProvCache = { list: list, exp: Date.now() + 1800000 };
    } catch (_) {}
  }
  const provs = fqProvCache.list || Object.keys(FQ_ALIAS).map(function (id) { return { id: id, label: FQ_ALIAS[id] }; });
  const isTv = ctx.type === "series";
  const path = isTv ? "stream-tv" : "stream-movie";
  const out = [];
  const seen = {};

  await Promise.all(provs.map(async function (p) {
    const qs = isTv
      ? ("tmdbId=" + ctx.tmdbId + "&season=" + ctx.season + "&episode=" + ctx.episode + "&provider=" + encodeURIComponent(p.id))
      : ("tmdbId=" + ctx.tmdbId + "&provider=" + encodeURIComponent(p.id));
    try {
      let r = await httpJson(root + "/" + path + "?" + qs, { timeout: 4500 });
      let links = (r.data && (r.data.links || r.data.streams || r.data.sources || (r.data.data && (r.data.data.links || r.data.data.streams || r.data.data.sources)))) || [];
      if (!r.data || !r.data.success || !links.length) {
        r = await httpJson(root + "/" + path + "?" + qs + "&proxy=false&noProxy=true", { timeout: 4000 });
        links = (r.data && (r.data.links || r.data.streams || r.data.sources || (r.data.data && (r.data.data.links || r.data.data.streams || r.data.data.sources)))) || [];
      }
      links.forEach(function (it) {
        if (!it || !/^https?:\/\//i.test(it.url || "") || seen[it.url]) return;
        seen[it.url] = 1;
        const lang = it.hlsAudioLanguage || it.language || it.lang || it.audio || FQ_LANG[p.id.toLowerCase()] || "EN";
        out.push({
          provider: "FlixQuest",
          server: p.label + (shortLangTag(lang) ? (" • " + shortLangTag(lang)) : ""),
          quality: normalizeQuality(it.quality || "720p"),
          info: p.label + " • " + lang + ((it.isM3U8 || it.url.indexOf(".m3u8") >= 0) ? " • HLS" : ""),
          url: it.url,
          headers: it.headers && typeof it.headers === "object" ? it.headers : {},
          matchScore: 100,
          matchedTitle: ctx.title
        });
      });
    } catch (_) {}
  }));
  return out;
}

// 3. VixSrc
async function provVixSrc(ctx) {
  if (!ctx.tmdbId) return [];
  const base = "https://vixsrc.to";
  const pageUrl = ctx.type === "series" ? (base + "/tv/" + ctx.tmdbId + "/" + ctx.season + "/" + ctx.episode) : (base + "/movie/" + ctx.tmdbId);
  try {
    const r = await httpText(pageUrl, { timeout: 4000, headers: { "User-Agent": UA_MOBILE, Referer: base + "/" } });
    const um = r.text.match(/window\.masterPlaylist\s*=\s*\{[\s\S]*?url:\s*['"]([^'"]+)['"]/);
    const tm = r.text.match(/['"]token['"]\s*:\s*['"]([^'"]+)['"]/);
    const em = r.text.match(/['"]expires['"]\s*:\s*['"]([^'"]+)['"]/);
    if (!um || !tm || !em) return [];
    let raw = um[1];
    if (raw.startsWith("//")) raw = "https:" + raw;
    else if (raw.startsWith("/")) raw = base + raw;
    else if (!/^https?:\/\//i.test(raw)) raw = base + "/" + raw;
    const master = raw + (raw.indexOf("?") >= 0 ? "&" : "?") + "token=" + encodeURIComponent(tm[1]) + "&expires=" + encodeURIComponent(em[1]) + "&h=1&lang=en";
    return [{ provider: "VixSrc", server: "VixSrc • EN", quality: "1080p", info: "VixSrc Master HLS", url: master, headers: { Referer: pageUrl, Origin: base, "User-Agent": UA_MOBILE }, matchScore: 100, matchedTitle: ctx.title }];
  } catch (_) { return []; }
}

// 4. Sflix + RKMovies (wefeed-h5api-bff multi-dub across all 4 mirrors)
async function provSflixAndRK(ctx) {
  if (!ctx.title) return [];
  const apiDomains = ["https://h5-api.aoneroom.com", "https://sflix.film", "https://movie-box.co", "https://123moviesfree.club"];
  const playerUrl = "https://mzfi.me";
  const wantType = ctx.type === "series" ? 2 : 1;
  const queries = buildSearchQueries(ctx.title, ctx.altTitles).slice(0, 2);

  let picked = null;
  for (let qi = 0; qi < queries.length; qi++) {
    const body = JSON.stringify({ keyword: queries[qi], page: 1, perPage: 20, subjectType: wantType });
    try {
      const items = await raceAny(apiDomains.map(async function (dom) {
        const r = await httpJson(dom + "/wefeed-h5api-bff/subject/search", {
          method: "POST", timeout: 4000, body: body,
          headers: { "User-Agent": UA_MOBILE, Accept: "application/json", "Content-Type": "application/json", Cookie: SFLIX_COOKIE, Origin: dom, Referer: dom + "/", "x-client-info": '{"timezone":"Asia/Calcutta"}', "x-request-lang": "en", "x-vip-restrict": "0", "x-no-high-risk-restrict": "0" }
        });
        const list = r.data && r.data.data && (r.data.data.items || r.data.data.subjectList);
        if (Array.isArray(list) && list.length) return list;
        throw new Error("No items");
      }));
      const mapped = items.filter(function (x) { return x && x.detailPath && x.title; }).map(function (x) {
        return {
          subjectId: String(x.subjectId || ""),
          detailPath: String(x.detailPath),
          title: String(x.title).split("[")[0].trim(),
          type: Number(x.subjectType) === 2 ? "series" : "movie",
          year: parseInt(String(x.releaseDate || "").slice(0, 4), 10) || 0,
          dubs: Array.isArray(x.dubs) ? x.dubs : []
        };
      });
      picked = pickBestMatch(mapped, ctx.title, function (x) { return x.title; }, { year: ctx.year, type: ctx.type, season: ctx.season, altTitles: ctx.altTitles }, 45);
      if (picked) break;
    } catch (_) {}
  }
  if (!picked) return [];

  let subject = picked.item;
  try {
    const det = await raceAny(apiDomains.map(async function (dom) {
      const r = await httpJson(dom + "/wefeed-h5api-bff/detail?detailPath=" + encodeURIComponent(subject.detailPath), {
        timeout: 3600,
        headers: { "User-Agent": UA_MOBILE, Accept: "application/json", Cookie: SFLIX_COOKIE, Origin: dom, Referer: dom + "/" }
      });
      if (r.data && r.data.data && r.data.data.subject) return r.data.data.subject;
      throw new Error("No detail");
    }));
    if (det) {
      subject = {
        subjectId: String(det.subjectId || subject.subjectId),
        detailPath: String(det.detailPath || subject.detailPath),
        dubs: Array.isArray(det.dubs) ? det.dubs : subject.dubs
      };
    }
  } catch (_) {}

  const servers = [];
  if (subject.subjectId) servers.push({ id: subject.subjectId, dp: subject.detailPath, lang: "Original" });
  (subject.dubs || []).forEach(function (d) {
    const dId = String((d && d.subjectId) || "");
    const dDp = String((d && d.detailPath) || subject.detailPath);
    const dLang = String((d && d.lanName) || "Dub");
    if (dId && !servers.some(function (s) { return s.id === dId; })) servers.push({ id: dId, dp: dDp, lang: dLang });
    else if (dId === subject.subjectId && servers[0] && servers[0].lang === "Original") servers[0].lang = dLang;
  });
  servers.sort(function (a, b) { return (b.lang.toLowerCase().indexOf("hindi") >= 0 ? 1 : 0) - (a.lang.toLowerCase().indexOf("hindi") >= 0 ? 1 : 0); });

  const se = ctx.type === "series" ? Math.max(1, ctx.season) : 0;
  const ep = ctx.type === "series" ? Math.max(1, ctx.episode) : 0;
  const out = [];
  const seen = {};

  await Promise.all(servers.slice(0, 5).map(async function (srv) {
    try {
      const path = "/wefeed-h5api-bff/subject/play?subjectId=" + encodeURIComponent(srv.id) + "&se=" + se + "&ep=" + ep + "&detailPath=" + encodeURIComponent(srv.dp) + "&streamSignType=1&supportCodecs%5Bhevc%5D=1&supportCodecs%5Bh264%5D=1";
      const ref = playerUrl + "/spa/videoPlayPage/movies/" + srv.dp + "?id=" + srv.id + "&type=/movie/detail&lang=en";
      const dNode = await raceAny(apiDomains.map(async function (dom) {
        const r = await httpJson(dom + path, {
          timeout: 4000,
          headers: { "User-Agent": UA_MOBILE, Accept: "application/json", Cookie: SFLIX_COOKIE, Origin: playerUrl, Referer: ref, "x-client-info": '{"timezone":"Asia/Calcutta"}', "x-request-lang": "en", "x-vip-restrict": "0", "x-no-high-risk-restrict": "0" }
        });
        const d = r.data && r.data.data;
        if (d && ((d.dash && d.dash.length) || (d.hls && d.hls.length) || (d.streams && d.streams.length))) return d;
        throw new Error("Empty play");
      }));
      [["DASH", dNode.dash], ["HLS", dNode.hls], ["MP4", dNode.streams]].forEach(function (pair) {
        const arr = Array.isArray(pair[1]) ? pair[1] : [];
        arr.forEach(function (it) {
          if (!it || it.vipLocked || !/^https?:\/\//i.test(it.url || "") || seen[it.url]) return;
          seen[it.url] = 1;
          const resList = String(it.resolutions || "").split(",").map(function (n) { return parseInt(n.trim(), 10); }).filter(function (n) { return !isNaN(n); });
          const maxRes = resList.length ? Math.max.apply(null, resList) : 720;
          const q = (pair[0] === "DASH" && resList.length > 1) ? "1080p/720p Auto" : normalizeQuality(maxRes + "p");
          const hdrs = { Origin: playerUrl, Referer: playerUrl + "/", "User-Agent": UA_MOBILE, Accept: "*/*" };
          if (it.signCookie) { hdrs[it.signHeaderKey || "X-MB-Token"] = it.signCookie; hdrs.Cookie = it.signCookie; }
          out.push({
            provider: "Sflix/RK",
            server: "Sflix • " + (shortLangTag(srv.lang) || srv.lang) + " [" + pair[0] + "]",
            quality: q,
            info: srv.lang + " • " + pair[0] + " • " + q,
            url: it.url,
            headers: hdrs,
            matchScore: picked.score,
            matchedTitle: picked.matchedTitle
          });
        });
      });
    } catch (_) {}
  }));
  return out;
}

// 5. MovieBox Signed Mobile API (Pure-JS MD5 + HMAC-MD5!)
const MB_HOSTS = ["https://api3.aoneroom.com", "https://apig.inmoviebox.com", "https://apii.inmoviebox.com"];
const MB_KEYS = [
  b64ToBytes(b64Decode("NzZpUmwwN3MweFNOOWpxbUVXQXQ3OUVCSlp1bElRSXNWNjRGWnIyTw==")),
  b64ToBytes(b64Decode("WHFuMm5uTzQxL0w5Mm8xaXVYaFNMSFRiWHZZNFo1Wlo2Mm04bVNMQQ=="))
];
const MB_DEVICE_ID = randomHex(16);
const MB_CLIENT_INFO = JSON.stringify({ package_name: "com.community.oneroom", version_name: "4.0.04.1112.03", version_code: 50020134, os: "android", os_version: "14", device_id: MB_DEVICE_ID, install_store: "official", brand: "Google", model: "Pixel 8", system_language: "en", net: "NETWORK_WIFI", region: "IN", timezone: "Asia/Calcutta", sp_code: "" });
let mbState = { host: MB_HOSTS[0], token: "", exp: 0 };

async function mbRequest(base, path, params, body, alt) {
  const qs = encodeQuery(params || {});
  const route = path + (qs ? "?" + qs : "");
  const ts = String(Date.now());
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const ct = (payload === undefined || path.indexOf("visitor-login") >= 0) ? "application/json" : "application/json; charset=utf-8";
  const pBytes = payload === undefined ? [] : utf8ToBytes(payload);
  const canonical = [
    payload === undefined ? "GET" : "POST",
    "application/json",
    ct,
    payload === undefined ? "" : String(pBytes.length),
    ts,
    payload === undefined ? "" : md5Hex(pBytes.slice(0, 102400)),
    route
  ].join("\n");
  const sig = ts + "|2|" + hmacMd5Base64(MB_KEYS[alt ? 1 : 0], canonical);
  const headers = {
    "User-Agent": "com.community.oneroom/50020134 (Linux; U; Android 14; en_IN; Pixel 8; Build/UD1A.230803.041; Cronet/145.0.7582.0)",
    Accept: "application/json",
    "Content-Type": ct,
    "x-tr-signature": sig,
    "x-client-token": ts + "," + md5Hex(ts.split("").reverse().join("")),
    "x-client-info": MB_CLIENT_INFO,
    "x-client-status": "0",
    "x-play-mode": "2",
    "x-client-build": "1793366173719104383.d7a1fb415ac995ca890664b0f01e4099-1793366048368718383.dbf44f9f0efa9b445e4f194092a71f01"
  };
  if (mbState.token && path.indexOf("visitor-login") < 0) headers.Authorization = "Bearer " + mbState.token;
  const r = await httpJson(base + route, { method: payload === undefined ? "GET" : "POST", body: payload, headers: headers, timeout: 4500 });
  if (r.status === 401) return { code: 401 };
  if (r.status < 200 || r.status >= 300) throw new Error("MB HTTP " + r.status);
  return r.data || {};
}

async function mbLogin() {
  if (mbState.token && Date.now() < mbState.exp) return true;
  mbState.token = "";
  const list = [mbState.host].concat(MB_HOSTS.filter(function (h) { return h !== mbState.host; }));
  for (let i = 0; i < list.length; i++) {
    try {
      const res = await mbRequest(list[i], "/wefeed-mobile-bff/user-api/visitor-login", {}, {}, false);
      if (res && res.data && res.data.token) {
        mbState = { host: list[i], token: res.data.token, exp: Date.now() + 1800000 };
        return true;
      }
    } catch (_) {}
  }
  return false;
}

async function mbCall(path, params, body, alt) {
  if (!(await mbLogin())) return null;
  let res = await mbRequest(mbState.host, path, params, body, alt);
  if (res && res.code === 401) {
    mbState.exp = 0;
    if (!(await mbLogin())) return null;
    res = await mbRequest(mbState.host, path, params, body, alt);
  }
  return res && res.code === 0 ? (res.data || {}) : null;
}

function mbPolicyUrl(cookie) {
  const m = /Edge-Cache-Cookie=urlprefix=([^:;\s]+)/.exec(cookie || "");
  if (m && m[1]) {
    const dec = b64Decode(m[1]);
    if (dec) return dec.replace(/\/+$/, "") + "/index.mpd";
  }
  return null;
}

async function provMovieBox(ctx) {
  if (!ctx.title) return [];
  try {
    const data = await mbCall("/wefeed-mobile-bff/subject-api/search/v2", {}, { page: 1, perPage: 20, keyword: ctx.title, restrictKid: 1 }, false);
    if (!data) return [];
    const results = Array.isArray(data.results) ? data.results : [];
    const cands = (Array.isArray(data.subjects) ? data.subjects : []).concat(
      [].concat.apply([], results.map(function (x) { return Array.isArray(x.subjects) ? x.subjects : []; })),
      results
    );
    const wantedType = ctx.type === "series" ? 2 : 1;
    const seenS = {};
    const mapped = [];
    for (let i = 0; i < cands.length; i++) {
      const x = cands[i];
      const sid = String((x && (x.subjectId || x.id)) || "");
      const ct = (x && (x.title || x.name)) || "";
      if (!sid || !ct || seenS[sid]) continue;
      if (Number(x.subjectType || wantedType) !== wantedType) continue;
      seenS[sid] = 1;
      mapped.push({ id: sid, title: String(ct).split("[")[0].trim(), type: wantedType === 2 ? "series" : "movie", year: parseInt(String(x.releaseDate || "").slice(0, 4), 10) || 0 });
    }
    const ranked = rankMatches(mapped, ctx.title, function (x) { return x.title; }, { year: ctx.year, type: ctx.type, season: ctx.season, altTitles: ctx.altTitles }, 45, 3);
    if (!ranked.length) return [];

    const out = [];
    const seenU = {};
    await Promise.all(ranked.map(async function (entry) {
      const params = { subjectId: entry.item.id, se: String(ctx.type === "series" ? ctx.season : 0), ep: String(ctx.type === "series" ? ctx.episode : 0) };
      const eps = ["play-info/v2", "play-info"];
      for (let ei = 0; ei < eps.length; ei++) {
        const info = await mbCall("/wefeed-mobile-bff/subject-api/" + eps[ei], params, undefined, eps[ei].endsWith("/v2")).catch(function () { return null; });
        if (!info || !Array.isArray(info.streams)) continue;
        info.streams.forEach(function (st) {
          const rawUrl = st.url || "";
          const url = mbPolicyUrl(st.signCookie) || rawUrl;
          if (!/^https?:\/\//i.test(url)) return;
          if (url.indexOf("b164fbfb4347792950bdfbfb563d39d9") >= 0) return;
          if (url === rawUrl && rawUrl.indexOf("/other/2026/09/") >= 0) return;
          if (seenU[url]) return;
          seenU[url] = 1;
          const hdrs = Object.assign({}, st.headers || {});
          if (st.signCookie) hdrs.Cookie = st.signCookie;
          const lt = shortLangTag(st.lanName || "");
          out.push({ provider: "MovieBox", server: "MovieBox • " + (lt || st.codecName || st.format || "Direct"), quality: normalizeQuality(st.resolutions || st.resolution), info: entry.matchedTitle + (st.format ? (" • " + st.format) : ""), url: url, headers: hdrs, matchScore: entry.score, matchedTitle: entry.matchedTitle });
        });
        if (out.length) break;
      }
    }));
    return out;
  } catch (_) { return []; }
}

// 6. Castle (Pure-JS AES-128-CBC Decrypt!)
const CASTLE_BASES = ["https://api.hlowb.com", "https://api.fstcy.com"];
const CASTLE_PKG = "com.external.castle";
const CASTLE_CHANNEL = "IndiaA";
const CASTLE_SIGN = "ED0955EB04E67A1D9F3305B95454FED485261475";
const CASTLE_PEPPER = utf8ToBytes("T!BgJB");
const CASTLE_UA = "okhttp/4.9.3";
let castleKeyCache = { base: CASTLE_BASES[0], secKey: "", exp: 0 };

function decryptCastleBlob(rawText, secKeyB64) {
  let blob = String(rawText || "").trim();
  if (blob.startsWith("{")) {
    try {
      const o = JSON.parse(blob);
      if (typeof o.data === "string" && o.data) blob = o.data;
      else if (o.data && typeof o.data === "object") return o.data;
    } catch (_) {}
  }
  if (!blob) return null;
  const combined = b64ToBytes(secKeyB64).concat(CASTLE_PEPPER);
  const key = combined.slice(0, 16);
  while (key.length < 16) key.push(0);
  const plain = aesCbcDecryptUtf8(blob, key, key);
  if (!plain) return null;
  try {
    const outer = JSON.parse(plain);
    return outer.data || outer;
  } catch (_) { return null; }
}

async function castleAuth() {
  if (castleKeyCache.secKey && Date.now() < castleKeyCache.exp) return castleKeyCache;
  try {
    const found = await raceAny(CASTLE_BASES.map(async function (b) {
      const r = await httpJson(b + "/v0.1/system/getSecurityKey/1?channel=" + CASTLE_CHANNEL + "&clientType=1&lang=en-US", {
        timeout: 3200, headers: { "User-Agent": CASTLE_UA, Accept: "application/json", Referer: b + "/" }
      });
      const k = r.data && typeof r.data.data === "string" ? r.data.data.trim() : "";
      if (k) return { base: b, secKey: k };
      throw new Error("No key");
    }));
    castleKeyCache = { base: found.base, secKey: found.secKey, exp: Date.now() + 1800000 };
    return castleKeyCache;
  } catch (_) { return null; }
}

function castleCandidates(rawUrl) {
  const stripped = String(rawUrl || "").split("?")[0].replace(/^(https?:\/\/)img1\./, "$1img.");
  const dir = stripped.slice(0, stripped.lastIndexOf("/"));
  const out = [{ url: dir + "/index.m3u8", q: /[/_]2k(?:ts)?$/i.test(dir) ? 1440 : (parseInt((dir.match(/[_/](\d{3,4})(?:ts)?$/) || [])[1], 10) || 720) }];
  const mLang = dir.match(/^(.*\/)([A-Za-z]+)_(?:\d+|2k)(?:ts)?$/i);
  if (mLang) {
    const p = mLang[1], l = mLang[2];
    [[1440, "_1440"], [1440, "_2k"], [1080, "_1080"], [720, "_720ts"], [480, "_480ts"]].forEach(function (pair) {
      out.push({ url: p + l + pair[1] + "/index.m3u8", q: pair[0] });
    });
  }
  const seen = {};
  return out.filter(function (c) { if (seen[c.url]) return false; seen[c.url] = 1; return true; });
}

async function isM3u8Live(url) {
  try {
    const r = await httpText(url, { timeout: 2200, headers: { Range: "bytes=0-80" } });
    return (r.status === 200 || r.status === 206) && r.text.indexOf("#EXTM3U") >= 0;
  } catch (_) { return false; }
}

async function provCastle(ctx) {
  if (!ctx.title) return [];
  const auth = await castleAuth();
  if (!auth) return [];
  const hdrs = { "User-Agent": CASTLE_UA, Accept: "application/json", "Accept-Language": "en-US,en;q=0.9", Referer: auth.base + "/" };
  const cGet = function (u) { return httpText(u, { timeout: 3600, headers: hdrs }).then(function (r) { return decryptCastleBlob(r.text, auth.secKey); }).catch(function () { return null; }); };
  const cPost = function (u, bodyObj) { return httpText(u, { method: "POST", timeout: 3600, body: JSON.stringify(bodyObj), headers: Object.assign({}, hdrs, { "Content-Type": "application/json; charset=utf-8" }) }).then(function (r) { return decryptCastleBlob(r.text, auth.secKey); }).catch(function () { return null; }); };

  try {
    const sData = await cGet(auth.base + "/film-api/v1.1.0/movie/searchByKeyword?channel=" + CASTLE_CHANNEL + "&clientType=1&keyword=" + encodeURIComponent(ctx.title) + "&lang=en-US&mode=1&packageName=" + CASTLE_PKG + "&page=1&size=30");
    const rows = sData && Array.isArray(sData.rows) ? sData.rows : [];
    if (!rows.length) return [];
    const mapped = rows.map(function (r) {
      return Object.assign({}, r, { type: [1, 3, 5].indexOf(Number(r.movieType)) >= 0 ? "series" : "movie", year: parseInt(String(r.year || r.publishYear || "").slice(0, 4), 10) || 0 });
    });
    const picked = pickBestMatch(mapped, ctx.title, function (r) { return r.title || ""; }, { year: ctx.year, type: ctx.type, season: ctx.season, altTitles: ctx.altTitles }, 42);
    if (!picked) return [];

    let sid = String(picked.item.id || picked.item.redirectId || "");
    if (!sid) return [];
    let det = await cGet(auth.base + "/film-api/v1.9.9/movie?channel=" + CASTLE_CHANNEL + "&clientType=1&lang=en-US&movieId=" + sid + "&packageName=" + CASTLE_PKG);
    if (!det) return [];

    if (ctx.type === "series" && Array.isArray(det.seasons) && det.seasons.length > 1) {
      const sObj = det.seasons.find(function (s) { return Number(s.number) === Number(ctx.season); });
      if (sObj && sObj.movieId) {
        sid = String(sObj.movieId);
        det = (await cGet(auth.base + "/film-api/v1.9.9/movie?channel=" + CASTLE_CHANNEL + "&clientType=1&lang=en-US&movieId=" + sid + "&packageName=" + CASTLE_PKG)) || det;
      }
    }
    const eps = Array.isArray(det.episodes) ? det.episodes : [];
    if (!eps.length) return [];
    const epObj = ctx.type === "series" ? (eps.find(function (e) { return Number(e.number) === Number(ctx.episode); }) || eps[ctx.episode - 1]) : eps[0];
    const epId = epObj && epObj.id ? String(epObj.id) : "";
    if (!epId) return [];

    const tracks = (Array.isArray(epObj.tracks) ? epObj.tracks : []).map(function (t) {
      return { langId: (t.languageId !== undefined && t.languageId !== null) ? String(t.languageId) : null, label: String(t.languageName || t.abbreviate || "Audio").trim(), sep: Boolean(t.existIndividualVideo) };
    });
    const tgtTracks = !tracks.length ? [{ langId: null, label: "Original" }] : (tracks.some(function (t) { return t.sep; }) ? tracks.slice(0, 4) : [tracks[0]].concat(tracks.slice(1, 3)));
    const vEp = auth.base + "/film-api/v2.0.1/movie/getVideo2?clientType=1&packageName=" + CASTLE_PKG + "&channel=" + CASTLE_CHANNEL + "&lang=en-US";
    const out = [];
    const seen = {};

    await Promise.all(tgtTracks.map(async function (tr) {
      const stList = (await Promise.all([4, 3, 2, 1].map(function (res) {
        const payload = { mode: "1", appMarket: "GuanWang", clientType: "1", woolUser: "false", apkSignKey: CASTLE_SIGN, androidVersion: "13", ...(tr.langId ? { languageId: tr.langId } : {}), movieId: sid, episodeId: epId, isNewUser: "true", resolution: String(res), packageName: CASTLE_PKG };
        return cPost(vEp, payload);
      }))).filter(Boolean);
      if (!stList.length) return;
      const cands = [];
      stList.forEach(function (st) {
        const vu = st.videoUrl || st.url || "";
        if (vu) castleCandidates(vu).forEach(function (c) { cands.push(c); });
      });
      const checks = await Promise.all(cands.slice(0, 6).map(async function (c) { return (await isM3u8Live(c.url)) ? c : null; }));
      const working = checks.filter(Boolean).sort(function (a, b) { return b.q - a.q; });
      if (working.length) {
        working.forEach(function (w) {
          if (seen[w.url]) return;
          seen[w.url] = 1;
          out.push({ provider: "Castle", server: "Castle • " + (shortLangTag(tr.label) || tr.label), quality: w.q === 1440 ? "1440p" : (w.q + "p"), info: tr.label + " • HLS", url: w.url, headers: { Referer: auth.base + "/", "User-Agent": CASTLE_UA }, matchScore: picked.score, matchedTitle: picked.matchedTitle });
        });
      } else {
        const fb = stList.find(function (s) { return (s.videoUrl || s.url) && !s.permissionDenied; });
        const vu = fb && (fb.videoUrl || fb.url);
        if (vu && !seen[vu]) { seen[vu] = 1; out.push({ provider: "Castle", server: "Castle • " + (shortLangTag(tr.label) || tr.label), quality: "HD", info: tr.label + " • HLS", url: vu, headers: { Referer: auth.base + "/", "User-Agent": CASTLE_UA }, matchScore: picked.score, matchedTitle: picked.matchedTitle }); }
      }
    }));
    return out;
  } catch (_) { return []; }
}

// 7. MX Player API
async function provMxPlayer(ctx) {
  if (!ctx.title) return [];
  const api = "https://api.mxplayer.in/v1/web";
  const cdn = "https://d3sgzbosmwirao.cloudfront.net/";
  const hdrs = { "User-Agent": UA_DESKTOP, Accept: "application/json, text/plain, */*", "Content-Type": "application/json", Referer: "https://www.mxplayer.in/", Origin: "https://www.mxplayer.in" };
  const params = "device-density=2&platform=com.mxplay.desktop&content-languages=hi,en,ta,te,ml,kn&kids-mode-enabled=false&userid=" + randomUuid();
  try {
    const sr = await httpJson(api + "/search/resultv2?query=" + encodeURIComponent(ctx.title) + "&" + params, { method: "POST", body: "{}", timeout: 4000, headers: hdrs });
    const want = ctx.type === "series" ? "tvshow" : "movie";
    const items = [];
    ((sr.data && sr.data.sections) || []).forEach(function (sec) {
      (sec.items || []).forEach(function (it) { if (it && it.type === want && it.id && it.title) items.push({ id: it.id, title: it.title, type: ctx.type }); });
    });
    const picked = pickBestMatch(items, ctx.title, function (x) { return x.title; }, { year: ctx.year, type: ctx.type, season: ctx.season, altTitles: ctx.altTitles }, 50);
    if (!picked) return [];
    let tid = picked.item.id, dt = "movie";
    if (ctx.type === "series") {
      const sh = await httpJson(api + "/detail/video?type=tvshow&id=" + tid + "&" + params, { timeout: 3600, headers: hdrs });
      const tabs = (sh.data && sh.data.tabs) || [];
      const tab = tabs.find(function (t) { return Number(t.sequence) === Number(ctx.season) || String(t.title || "").toLowerCase().indexOf("season " + ctx.season) >= 0; }) || tabs[0];
      if (!tab || !tab.api) return [];
      let next = null, epId = "";
      for (let p = 0; p < 4; p++) {
        let full = /^https?:\/\//i.test(tab.api) ? tab.api : (api + "/" + tab.api.replace(/^\/+/, ""));
        full += (full.indexOf("?") >= 0 ? "&" : "?") + (next ? ("next=" + encodeURIComponent(next) + "&") : "") + params;
        const pg = await httpJson(full, { timeout: 3600, headers: hdrs });
        const hit = ((pg.data && pg.data.items) || []).find(function (it) { return Number(it.sequence) === Number(ctx.episode); });
        if (hit && hit.id) { epId = hit.id; break; }
        next = pg.data && pg.data.next; if (!next) break;
      }
      if (!epId) return [];
      tid = epId; dt = "episode";
    }
    const dr = await httpJson(api + "/detail/video?type=" + dt + "&id=" + tid + "&" + params, { timeout: 3600, headers: hdrs });
    const st = dr.data && dr.data.stream;
    if (!st || st.drmProtect) return [];
    const lang = (dr.data.languages && dr.data.languages[0]) || "HI";
    const out = [], seen = {};
    function push(tier, raw) {
      if (!raw) return;
      const u = /^https?:\/\//i.test(raw) ? raw : (cdn + raw.replace(/^\/+/, ""));
      if (seen[u]) return; seen[u] = 1;
      out.push({ provider: "MXPlayer", server: "MX Player • " + (shortLangTag(lang) || "HI"), quality: tier.indexOf("HIGH") >= 0 ? "1080p" : "720p", info: lang + " • " + tier + " • HLS", url: u, headers: { Referer: "https://www.mxplayer.in/", "User-Agent": UA_DESKTOP }, matchScore: picked.score, matchedTitle: picked.matchedTitle });
    }
    ["high", "base", "main"].forEach(function (k) { push(k.toUpperCase(), st.hls && st.hls[k]); });
    push("3RD", st.thirdParty && st.thirdParty.hlsUrl);
    ["high", "base", "main"].forEach(function (k) { push("MX-" + k.toUpperCase(), st.mxplay && st.mxplay.hls && st.mxplay.hls[k]); });
    return out;
  } catch (_) { return []; }
}

// 8. PlayDramaFlix
async function provPlayDramaFlix(ctx) {
  if (!ctx.title) return [];
  const base = "https://www.playdramaflix.com";
  const hdrs = { "User-Agent": UA_MOBILE, Referer: base + "/" };
  const queries = buildSearchQueries(ctx.title, ctx.altTitles).slice(0, 2);
  const cands = [];
  const seenC = {};
  for (let i = 0; i < queries.length; i++) {
    try {
      const r = await httpJson(base + "/ajax/live_search.php?q=" + encodeURIComponent(queries[i]), { timeout: 3600, headers: Object.assign({}, hdrs, { "X-Requested-With": "XMLHttpRequest" }) });
      if (r.data && r.data.status === "success" && Array.isArray(r.data.results)) {
        r.data.results.forEach(function (obj) {
          const slug = String(obj.slug || "").replace(/^\/+/, "");
          if (!slug || !obj.title) return;
          const u = base + "/" + slug;
          if (!seenC[u]) { seenC[u] = 1; cands.push({ url: u, title: obj.title, lang: obj.language || "", type: String(obj.type || "").toLowerCase() === "movie" ? "movie" : "series", year: Number(obj.year) || 0 }); }
        });
      }
    } catch (_) {}
    if (cands.length) break;
  }
  const ranked = rankMatches(cands, ctx.title, function (c) { return c.title; }, { year: ctx.year, type: ctx.type, season: ctx.season, altTitles: ctx.altTitles }, 48, 2);
  if (!ranked.length) return [];
  const out = [], seen = {};
  function isDecoy(u) { return /discover_serenity|animehindidub\.site|\/wp-content\/|winter-bg|preview|teaser|trailer|\/ads\//i.test(u); }

  await Promise.all(ranked.map(async function (entry) {
    try {
      const wUrl = ctx.type === "series" ? (entry.item.url + "?ep=" + ctx.episode) : entry.item.url;
      let r = await httpText(wUrl, { timeout: 4000, headers: hdrs });
      let html = r.text;
      const pIframe = extractIframes(html, wUrl).find(function (u) { return u.indexOf("/player/") >= 0; });
      if (pIframe) {
        const um = pIframe.match(/[?&]url=([^&#]+)/i);
        const sUrl = um ? safeDecode(um[1]) : "";
        if (sUrl && isDirectPlayableUrl(sUrl) && !isDecoy(sUrl) && !seen[sUrl]) {
          seen[sUrl] = 1;
          const pOrig = getOrigin(pIframe);
          out.push({ provider: "PlayDramaFlix", server: "PlayDrama" + (entry.item.lang ? (" • " + shortLangTag(entry.item.lang)) : ""), quality: normalizeQuality(sUrl), info: "PlayDramaFlix Direct", url: sUrl, headers: { "User-Agent": UA_MOBILE, Referer: pOrig + "/player/", Origin: pOrig }, matchScore: entry.score, matchedTitle: entry.matchedTitle });
        }
      }
      const epServers = extractJsJsonVar(html, "episodeServersData");
      const allEps = extractJsJsonVar(html, "allEpisodesData");
      const mServers = extractJsJsonVar(html, "movieServersData");
      let srvArr = null;
      if (epServers && typeof epServers === "object") {
        if (ctx.type === "series" && Array.isArray(allEps)) {
          const eo = allEps.find(function (e) { return Number(e.num) === Number(ctx.episode); });
          if (eo && eo.id && Array.isArray(epServers[String(eo.id)])) srvArr = epServers[String(eo.id)];
        }
        if (!srvArr) {
          const cid = (html.match(/var\s+currentEpisodeId\s*=\s*(\d+)/) || [])[1];
          if (cid && Array.isArray(epServers[cid])) srvArr = epServers[cid];
        }
      } else if (Array.isArray(mServers)) srvArr = mServers;

      if (Array.isArray(srvArr)) {
        for (let si = 0; si < srvArr.length; si++) {
          const s = srvArr[si];
          const rawUrl = s.raw_url ? toAbsolute(s.raw_url, wUrl) : "";
          const embUrl = s.embed_url ? toAbsolute(s.embed_url, wUrl) : "";
          if (rawUrl && !isDecoy(rawUrl) && isDirectPlayableUrl(rawUrl) && !seen[rawUrl]) {
            seen[rawUrl] = 1;
            out.push({ provider: "PlayDramaFlix", server: "PlayDrama" + (entry.item.lang ? (" • " + shortLangTag(entry.item.lang)) : ""), quality: normalizeQuality((s.quality || "") + " " + rawUrl), info: s.server_name || "Direct", url: rawUrl, headers: { "User-Agent": UA_MOBILE, Referer: "https://player.playdramaflix.com/", Origin: "https://player.playdramaflix.com" }, matchScore: entry.score, matchedTitle: entry.matchedTitle });
          } else if (embUrl && !isDecoy(embUrl)) {
            const resList = await resolveExtractorUrls(embUrl, wUrl, 0, s.quality || "");
            resList.forEach(function (rr) {
              if (!rr.url || seen[rr.url]) return; seen[rr.url] = 1;
              out.push({ provider: "PlayDramaFlix", server: "PlayDrama • " + rr.server, quality: rr.quality, info: s.server_name || rr.server, url: rr.url, headers: rr.headers, matchScore: entry.score, matchedTitle: entry.matchedTitle });
            });
          }
        }
      }
    } catch (_) {}
  }));
  return out;
}

// 9. ToonPlay (animesalt.streamindia.co.in/api + RavokBuzz/FlixCloud/AbyssPlayer)
async function provToonPlay(ctx) {
  if (!ctx.title) return [];
  const infoApi = "https://animesalt.streamindia.co.in/api";
  const extApis = ["https://anime.streamindia.co.in/api", "https://animesalt.streamindia.co.in/api"];
  const hdrs = { Accept: "application/json", Referer: "https://toonplay.in/", Origin: "https://toonplay.in" };
  try {
    let items = [];
    try {
      const sr = await httpJson(infoApi + "/search?q=" + encodeURIComponent(ctx.title), { timeout: 3600, headers: hdrs });
      const arr = (sr.data && (sr.data.results || (sr.data.data && (sr.data.data.results || sr.data.data.anime)) || (Array.isArray(sr.data.data) ? sr.data.data : []))) || [];
      items = arr.filter(function (x) { return x && x.id && x.title; }).map(function (x) {
        return { id: String(x.id), title: String(x.title), type: (String(x.type || "").toLowerCase().indexOf("movie") >= 0 || String(x.id).startsWith("movies-")) ? "movie" : "series" };
      });
    } catch (_) {}
    let picked = pickBestMatch(items, ctx.title, function (x) { return x.title; }, { year: ctx.year, type: ctx.type, season: ctx.season, altTitles: ctx.altTitles }, 52);
    if (!picked) {
      const slug = ctx.title.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-");
      const guessId = (ctx.type === "movie" ? "movies-" : "series-") + slug;
      try {
        const gi = await httpJson(infoApi + "/info?id=" + encodeURIComponent(guessId), { timeout: 3000, headers: hdrs });
        const gt = gi.data && ((gi.data.anime && gi.data.anime.title) || (gi.data.data && gi.data.data.title));
        if (gt) picked = { item: { id: guessId, title: gt }, score: 90, matchedTitle: gt };
      } catch (_) {}
    }
    if (!picked) return [];
    const cleanSlug = picked.item.id.replace(/^(?:series|movies|movie)-/, "");
    const epUrls = [];
    try {
      const ir = await httpJson(infoApi + "/info?id=" + encodeURIComponent(picked.item.id), { timeout: 3500, headers: hdrs });
      const an = ir.data && (ir.data.anime || ir.data.data);
      if (an && Array.isArray(an.seasonsList) && an.seasonsList.length) {
        const so = an.seasonsList.find(function (s) { return Number(s.season) === Number(ctx.season); }) || an.seasonsList[0];
        const eo = ctx.type === "movie" ? (so.episodes && so.episodes[0]) : ((so.episodes || []).find(function (e) { return Number(e.number) === Number(ctx.episode); }) || (so.episodes && so.episodes[ctx.episode - 1]));
        const eid = String((eo && eo.id) || "").replace(/^\/+|\/+$/g, "");
        if (/^https?:\/\//i.test(eid)) epUrls.push(eid);
        else if (eid) epUrls.push("https://animesalt.cx/" + eid + "/");
      }
    } catch (_) {}
    epUrls.push(ctx.type === "movie" ? ("https://animesalt.cx/movies/" + cleanSlug + "/") : ("https://animesalt.cx/episode/" + cleanSlug + "-" + ctx.season + "x" + ctx.episode + "/"));

    const players = [];
    for (let i = 0; i < epUrls.length && !players.length; i++) {
      const enc = encodeURIComponent(epUrls[i]);
      const resps = await Promise.all(extApis.map(function (a) { return httpJson(a + "/extract?url=" + enc, { timeout: 3800, headers: hdrs }).then(function (r) { return r.data && r.data.data; }).catch(function () { return null; }); }));
      resps.forEach(function (d) {
        if (!d) return;
        (d.watchServers || []).forEach(function (s) { if (s && s.url) players.push({ name: s.name || "Server", url: s.url }); });
        (d.videoPlayerUrls || []).forEach(function (u, idx) { if (u) players.push({ name: "Server " + (idx + 1), url: u }); });
        if (d.videoPlayerUrl) players.push({ name: "Primary", url: d.videoPlayerUrl });
      });
    }
    const out = [], seen = {};
    await Promise.all(players.slice(0, 6).map(async function (p) {
      if (p.url.indexOf("data=") >= 0) {
        try {
          let dec = safeDecode(p.url);
          if (/%3D|%2F/i.test(dec)) dec = safeDecode(dec);
          const rawB64 = dec.split("data=")[1].split("&")[0].replace(/\s/g, "+");
          const arr = JSON.parse(b64Decode(rawB64));
          if (!Array.isArray(arr)) return;
          await Promise.all(arr.slice(0, 5).map(async function (entry) {
            const lang = entry.language || "Multi";
            const inner = unescapeUrl(entry.link || "");
            if (!inner) return;
            (await resolveExtractorUrls(inner, "https://animesalt.streamindia.co.in/", 0, "")).forEach(function (rr) {
              if (!rr.url || seen[rr.url]) return; seen[rr.url] = 1;
              out.push({ provider: "ToonPlay", server: "ToonPlay • " + (shortLangTag(lang) || lang), quality: rr.quality, info: lang + " • " + p.name + " [" + rr.server + "]", url: rr.url, headers: rr.headers, matchScore: picked.score, matchedTitle: picked.matchedTitle });
            });
          }));
        } catch (_) {}
      } else {
        (await resolveExtractorUrls(p.url, "https://toonplay.in/", 0, "")).forEach(function (rr) {
          if (!rr.url || seen[rr.url]) return; seen[rr.url] = 1;
          out.push({ provider: "ToonPlay", server: "ToonPlay • " + rr.server, quality: rr.quality, info: p.name + " [" + rr.server + "]", url: rr.url, headers: rr.headers, matchScore: picked.score, matchedTitle: picked.matchedTitle });
        });
      }
    }));
    return out;
  } catch (_) { return []; }
}

// 10. Play4u API + XOR Unseal
function play4uUnseal(value, key) {
  const s = String(value || "");
  if (!s.startsWith("pa!~")) return s;
  const raw = b64ToBytes(s.slice(4));
  const kb = utf8ToBytes(key || "pa4u-stream-seal-v1");
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw[i] ^ kb[i % kb.length];
    if (code < 32 || code > 126) return "";
    out += String.fromCharCode(code);
  }
  return out;
}

async function provPlay4u(ctx) {
  if (!ctx.title) return [];
  const base = "https://play4u.org";
  const hdrs = { "User-Agent": UA_DESKTOP, Accept: "application/json,text/html,*/*", Referer: base + "/" };
  try {
    const sr = await httpJson(base + "/api/search.php?q=" + encodeURIComponent(ctx.title) + "&page=1&per_page=20&type=" + ctx.type, { timeout: 4200, headers: hdrs });
    const items = (sr.data && Array.isArray(sr.data.items)) ? sr.data.items : [];
    const mapped = items.filter(function (it) { return it && it.watch && it.title; }).map(function (it) {
      return { watch: it.watch, title: it.title, year: parseInt(String(it.year || "").slice(0, 4), 10) || 0, type: String(it.media_type || ctx.type).toLowerCase().indexOf("series") >= 0 ? "series" : "movie" };
    });
    const picked = pickBestMatch(mapped, ctx.title, function (x) { return x.title; }, { year: ctx.year, type: ctx.type, season: ctx.season, altTitles: ctx.altTitles }, 48);
    if (!picked) return [];
    const pr = await httpText(toAbsolute(picked.item.watch, base), { timeout: 4200, headers: hdrs });
    const sk = (pr.text.match(/window\.__PA_SEAL_KEY__\s*=\s*"([^"]*)"/) || [])[1] || "pa4u-stream-seal-v1";
    const out = [];
    const sHdrs = { Referer: base + "/", Origin: base, "User-Agent": UA_DESKTOP };
    if (ctx.type === "series") {
      const sp = extractJsJsonVar(pr.text, "__PA_SERIES__");
      if (!sp || !sp.seasons) return [];
      const sKeys = Object.keys(sp.seasons);
      for (let i = 0; i < sKeys.length; i++) {
        const sv = sp.seasons[sKeys[i]];
        if (Number(sv && (sv.number || sKeys[i])) !== Number(ctx.season)) continue;
        const eps = (sv && sv.episodes) || {};
        const eKeys = Object.keys(eps);
        for (let j = 0; j < eKeys.length; j++) {
          const ev = eps[eKeys[j]];
          if (Number(ev && (ev.number || eKeys[j])) !== Number(ctx.episode)) continue;
          const u = toAbsolute(play4uUnseal(ev.hls || "", sk), base);
          const lang = (ev.languages || []).map(function (l) { return l && l.name; }).filter(Boolean).join("/");
          if (u) out.push({ provider: "Play4u", server: "Play4u" + (lang ? (" • " + shortLangTag(lang)) : ""), quality: normalizeQuality(JSON.stringify(ev.qualities || "")), info: lang || "HLS", url: u, headers: sHdrs, matchScore: picked.score, matchedTitle: picked.matchedTitle });
        }
      }
    } else {
      const pp = extractJsJsonVar(pr.text, "__PA_PLAY__");
      ((pp && pp.streams) || []).forEach(function (st) {
        let u = toAbsolute(play4uUnseal(st.m3u8_url || "", sk), base);
        if (!u && st.domain_name && st.m3u8_path && String(st.m3u8_path).startsWith("/")) u = "https://" + String(st.domain_name).replace(/^https?:\/\//, "").replace(/\/+$/, "") + st.m3u8_path;
        if (!u) return;
        const lang = (st.languages || []).map(function (l) { return l && l.name; }).filter(Boolean).join("/");
        out.push({ provider: "Play4u", server: "Play4u • " + (st.label || st.print_name || "HLS"), quality: normalizeQuality(JSON.stringify(st.qualities || "")), info: lang || st.label || "HLS", url: u, headers: sHdrs, matchScore: picked.score, matchedTitle: picked.matchedTitle });
      });
    }
    return out;
  } catch (_) { return []; }
}

// 11. DashReels (TV only)
let drTokenCache = { token: "", exp: 0 };
async function provDashReels(ctx) {
  if (!ctx.title || ctx.type !== "series") return [];
  const originHdrs = { Referer: "https://dashreels.com/", Origin: "https://dashreels.com" };
  try {
    if (!drTokenCache.token || Date.now() >= drTokenCache.exp) {
      const ar = await httpJson("https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=AIzaSyB_2aDH3U9GS2J9CDahwqGPSZkTF59mzNc", {
        method: "POST", timeout: 3500, body: JSON.stringify({ returnSecureToken: true }),
        headers: Object.assign({}, originHdrs, { "Content-Type": "application/json" })
      });
      if (ar.data && ar.data.idToken) drTokenCache = { token: ar.data.idToken, exp: Date.now() + 3000000 };
    }
    const hdrs = Object.assign({}, originHdrs, { "x-tenant": "reels", "device-properties": "Country:IN, Version:1.2.72", "x-session-id": randomUuid(), ...(drTokenCache.token ? { Authorization: "Bearer " + drTokenCache.token } : {}) });
    const sr = await httpJson("https://lb.dashtoon.ai/reels/api/v1/shows?search=" + encodeURIComponent(ctx.title) + "&limit=20", { timeout: 3600, headers: hdrs });
    const arr = Array.isArray(sr.data) ? sr.data : ((sr.data && (sr.data.shows || sr.data.data)) || []);
    const picked = pickBestMatch(arr, ctx.title, function (x) { return x.name || x.title || ""; }, { type: "series", season: ctx.season, altTitles: ctx.altTitles }, 55);
    if (!picked) return [];
    const rr = await httpJson("https://lb.dashtoon.ai/reels/api/v2/reels/show/" + picked.item.id + "?sequence=" + ctx.episode, { timeout: 3600, headers: hdrs });
    const reels = Array.isArray(rr.data) ? rr.data : ((rr.data && (rr.data.reels || rr.data.data)) || []);
    const tgt = reels.find(function (r) { return Number(r.sequence) === Number(ctx.episode); }) || reels[0];
    if (!tgt) return [];
    const out = [];
    if (tgt.videoLinksMap && typeof tgt.videoLinksMap === "object") {
      Object.keys(tgt.videoLinksMap).forEach(function (q) {
        if (/^https?:\/\//i.test(tgt.videoLinksMap[q] || "")) out.push({ provider: "DashReels", server: "DashReels", quality: normalizeQuality(q), info: "Ep " + ctx.episode + " • " + q, url: tgt.videoLinksMap[q], headers: originHdrs, matchScore: picked.score, matchedTitle: picked.matchedTitle });
      });
    } else if (/^https?:\/\//i.test(tgt.videoUrl || "")) {
      out.push({ provider: "DashReels", server: "DashReels", quality: "HD", info: "Ep " + ctx.episode, url: tgt.videoUrl, headers: originHdrs, matchScore: picked.score, matchedTitle: picked.matchedTitle });
    }
    return out;
  } catch (_) { return []; }
}

// 12. YouTube Full Movies (Movie only, >=3600s)
const YT_OFFICIAL = { UCrtwzlQDYRs4vReNd_Ro91w: 1, UCvANYBOSmq2IasMM_djF_cQ: 1, UCD85jumzboZE1k_tsbPzuVQ: 1, UCWNylFF5xSiHkUgLBAkrg7Q: 1, UCcGv6BE6dGAzgVGf0Ds_SXw: 1, UCohACvzMUuJhJ7llReBHRag: 1, UCGH6FMbhlmVDUP96nQVYe2Q: 1, UCBOmfqgTZi7yDp4_3Lr_3lA: 1, UCEKWXRsfUHkan_D_ljU8Asw: 1, UCYauDsl_rswjQGpA0__Z9Pw: 1, UCpcsv3Ow_8IhoUGDEfPetsQ: 1, UCyoXW_Dse7fURq30EWl_CUA: 1, UCzqUBVAHHK6vz2e7z94tBuQ: 1 };
const YT_BLOCKED = /\b(?:explained|explanation|full story|audio story|movie story|katha|summary|review|narration|narrated|trailer|teaser|songs|scenes|climax)\b/i;

async function provYouTube(ctx) {
  if (ctx.type !== "movie" || !ctx.title) return [];
  const aUa = "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip";
  try {
    const query = [ctx.title, ctx.year || "", "full movie"].filter(Boolean).join(" ");
    const sr = await httpJson("https://www.youtube.com/youtubei/v1/search?key=AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8&prettyPrint=false", {
      method: "POST", timeout: 4000, headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36" },
      body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: "2.20240111.09.00", hl: "en", gl: "US" } }, query: query })
    });
    const secs = (sr.data && sr.data.contents && sr.data.contents.twoColumnSearchResultsRenderer && sr.data.contents.twoColumnSearchResultsRenderer.primaryContents && sr.data.contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer && sr.data.contents.twoColumnSearchResultsRenderer.primaryContents.sectionListRenderer.contents) || [];
    const wantToks = tokenize(ctx.title, true);
    const wantNorm = tokenize(ctx.title, false).join(" ");
    const cands = [];
    secs.forEach(function (sec) {
      ((sec.itemSectionRenderer && sec.itemSectionRenderer.contents) || []).forEach(function (it) {
        const vr = it && it.videoRenderer;
        if (!vr || !vr.videoId) return;
        const vt = (vr.title && (vr.title.simpleText || (vr.title.runs || []).map(function (r) { return r.text || ""; }).join(""))) || "";
        const durParts = String((vr.lengthText && vr.lengthText.simpleText) || "").split(":").map(Number);
        const dur = (durParts.length && !durParts.some(isNaN)) ? durParts.reduce(function (a, b) { return a * 60 + b; }, 0) : 0;
        if (!vt || dur < 3600 || YT_BLOCKED.test(vt)) return;
        const cToks = tokenize(vt, true);
        if (!wantToks.every(function (t) { return cToks.indexOf(t) >= 0; })) return;
        const chanId = ((vr.ownerText && vr.ownerText.runs && vr.ownerText.runs[0] && vr.ownerText.runs[0].navigationEndpoint && vr.ownerText.runs[0].navigationEndpoint.browseEndpoint && vr.ownerText.runs[0].navigationEndpoint.browseEndpoint.browseId) || "").replace(/-/g, "_");
        const starts = tokenize(vt, false).join(" ").indexOf(wantNorm) === 0;
        const isOff = Boolean(YT_OFFICIAL[chanId]);
        if (!isOff && !starts) return;
        cands.push({ id: vr.videoId, title: vt, rank: (isOff ? 100 : 0) + (starts ? 10 : 0) });
      });
    });
    cands.sort(function (a, b) { return b.rank - a.rank; });
    const out = [];
    await Promise.all(cands.slice(0, 2).map(async function (c) {
      try {
        const pr = await httpJson("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
          method: "POST", timeout: 3600, headers: { "Content-Type": "application/json", "User-Agent": aUa },
          body: JSON.stringify({ context: { client: { clientName: "ANDROID", clientVersion: "20.10.38", userAgent: aUa, hl: "en", osName: "Android", osVersion: "11" } }, videoId: c.id, contentCheckOk: true, racyCheckOk: true })
        });
        if (!pr.data || !pr.data.playabilityStatus || pr.data.playabilityStatus.status !== "OK") return;
        const best = ((pr.data.streamingData && pr.data.streamingData.formats) || []).filter(function (f) { return f && f.url && String(f.mimeType || "").indexOf("video/mp4") === 0; }).sort(function (a, b) { return (Number(b.height) || 0) - (Number(a.height) || 0); })[0];
        if (best && best.url) out.push({ provider: "YouTube", server: "YouTube Full Movie", quality: normalizeQuality(best.qualityLabel || (best.height + "p")), info: c.title, url: best.url, headers: { "User-Agent": aUa }, matchScore: c.rank >= 100 ? 95 : 80, matchedTitle: c.title });
      } catch (_) {}
    }));
    return out;
  } catch (_) { return []; }
}

// 13. AniVortex
async function provAniVortex(ctx) {
  if (!ctx.title) return [];
  const base = "https://api.anivortex.in";
  const hdrs = { "User-Agent": UA_DESKTOP, Accept: "application/json", Referer: base + "/" };
  let items = [];
  const paths = ["/api/search?q=" + encodeURIComponent(ctx.title), "/search?q=" + encodeURIComponent(ctx.title)];
  for (let i = 0; i < paths.length && !items.length; i++) {
    try {
      const r = await httpJson(base + paths[i], { timeout: 3500, headers: hdrs });
      const list = (r.data && (r.data.results || r.data.data || r.data.animes)) || (Array.isArray(r.data) ? r.data : []);
      if (Array.isArray(list) && list.length) items = list;
    } catch (_) {}
  }
  const picked = pickBestMatch(items, ctx.title, function (x) { return x.title || x.name || x.jname || ""; }, { year: ctx.year, type: ctx.type, season: ctx.season, altTitles: ctx.altTitles }, 52);
  if (!picked) return [];
  const id = picked.item.id || picked.item.slug || picked.item._id;
  if (!id) return [];
  const out = [], seen = {};
  const sps = ["/api/stream/" + encodeURIComponent(id) + "?season=" + ctx.season + "&episode=" + ctx.episode, "/api/episode/" + encodeURIComponent(id) + "/" + ctx.episode];
  for (let i = 0; i < sps.length && !out.length; i++) {
    try {
      const r = await httpJson(base + sps[i], { timeout: 3800, headers: hdrs });
      const srcs = (r.data && (r.data.sources || r.data.streams || r.data.links || (r.data.data && r.data.data.sources))) || [];
      for (let j = 0; j < Math.min(srcs.length, 5); j++) {
        const s = srcs[j];
        const raw = typeof s === "string" ? s : (s && (s.url || s.file || s.src || s.link));
        if (!/^https?:\/\//i.test(raw || "")) continue;
        const resolved = await resolveExtractorUrls(raw, base + "/", 0, "");
        const arr = resolved.length ? resolved : [{ server: (s && s.server) || "AniVortex", url: raw, headers: { "User-Agent": UA_DESKTOP, Referer: base + "/" } }];
        arr.forEach(function (rr) {
          if (!rr.url || seen[rr.url]) return; seen[rr.url] = 1;
          out.push({ provider: "AniVortex", server: "AniVortex • " + rr.server, quality: normalizeQuality((s && s.quality) || raw), info: picked.matchedTitle, url: rr.url, headers: rr.headers, matchScore: picked.score, matchedTitle: picked.matchedTitle });
        });
      }
    } catch (_) {}
  }
  return out;
}


// =========================================================================
// TIER 2 — Dedicated Kotlin-Ported Sites (DramaVerse, HindiDrama, KatDrama,
// India4Movies, KMMovies, Prmovies, SkymoviesHD, OlaMovies, Dramacool)
// =========================================================================

async function provDramacool(ctx) {
  if (!ctx.title) return [];
  const bases = ["https://asianc.id", "https://asianctv.do"];
  const vbOrigin = "https://vidbasic.top";
  const vbKey = utf8ToBytes("94588293375053432799222445521289");
  const vbIv = utf8ToBytes("5259228356829423");
  let detailHtml = "", detailUrl = "", activeBase = bases[0], picked = null;
  for (let i = 0; i < bases.length && !picked; i++) {
    try {
      const r = await httpText(bases[i] + "/search?type=drama&keyword=" + encodeURIComponent(ctx.title), { timeout: 3600, headers: { "User-Agent": UA_DESKTOP, Referer: bases[i] + "/" } });
      const cands = extractAnchors(r.text, bases[i]).filter(function (a) { return a.href.indexOf("/drama-detail/") >= 0; }).map(function (a) { return { url: a.href, title: a.title || a.text }; });
      picked = pickBestMatch(cands, ctx.title, function (c) { return c.title; }, { year: ctx.year, type: ctx.type, season: ctx.season, altTitles: ctx.altTitles }, 52);
      if (picked) { activeBase = bases[i]; detailUrl = picked.item.url; detailHtml = (await httpText(detailUrl, { timeout: 3600, headers: { "User-Agent": UA_DESKTOP, Referer: activeBase + "/" } })).text; }
    } catch (_) {}
  }
  if (!picked || !detailHtml) return [];
  const epAnchors = extractAnchors(detailHtml, activeBase).filter(function (a) { return /\/[^/]+-episode-/i.test(a.href) || /episode\s*\d+/i.test(a.text); }).reverse();
  if (!epAnchors.length) return [];
  const tgt = ctx.type === "series" ? (epAnchors.find(function (a) { return matchesEpisode(a.text + " " + a.href, ctx.season, ctx.episode); }) || epAnchors[ctx.episode - 1]) : epAnchors[0];
  if (!tgt) return [];
  try {
    const epHtml = (await httpText(tgt.href, { timeout: 3600, headers: { "User-Agent": UA_DESKTOP, Referer: detailUrl } })).text;
    const iframe = extractIframes(epHtml, vbOrigin)[0];
    if (!iframe) return [];
    const embHtml = (await httpText(iframe, { timeout: 3600, headers: { "User-Agent": UA_DESKTOP, Referer: tgt.href } })).text;
    const srvUrls = [];
    const re = /data-video\s*=\s*["']([^"']+)["']/gi;
    let m; while ((m = re.exec(embHtml)) && srvUrls.length < 4) srvUrls.push(toAbsolute(m[1], vbOrigin));
    const out = [];
    await Promise.all(srvUrls.map(async function (su) {
      if (su.indexOf("3rdplayer") >= 0) {
        try {
          const ph = (await httpText(su, { timeout: 3600, headers: { "User-Agent": UA_DESKTOP, Referer: iframe, Origin: vbOrigin } })).text;
          const cv = (ph.match(/data-name=['"]crypto['"][^>]*data-value=['"]([^'"]+)['"]/i) || ph.match(/data-value=['"]([^'"]+)['"][^>]*data-name=['"]crypto['"]/i) || [])[1];
          const dec = cv ? aesCbcDecryptUtf8(cv, vbKey, vbIv).trim() : "";
          if (/^https?:\/\//i.test(dec)) out.push({ provider: "Dramacool", server: "Dramacool • 1080p", quality: "1080p", info: "VidBasic HLS", url: dec, headers: { Referer: vbOrigin + "/", Origin: vbOrigin, "User-Agent": UA_DESKTOP }, matchScore: picked.score, matchedTitle: picked.matchedTitle });
        } catch (_) {}
      } else {
        (await resolveExtractorUrls(su, iframe, 0, "")).forEach(function (rr) {
          out.push({ provider: "Dramacool", server: "Dramacool • " + rr.server, quality: rr.quality, info: "Mirror", url: rr.url, headers: rr.headers, matchScore: picked.score, matchedTitle: picked.matchedTitle });
        });
      }
    }));
    return out;
  } catch (_) { return []; }
}

const SITE_LINK_RE = /hubcloud|hubdrive|hubcdn|hblinks|greenmotors|gdflix|gdlink|megaplay|streamtape|shavetape|voe\.|pixeldrain|pixelserver|xcloud|gofile|driveleech|drivehub|vegadrive|fastdl|filebee|filepress|vcloud|gpdl|10gbps|20gbps|gdshine|gamerxyt|multicloud|dlinstant|reqinstant|howblogs|kmcloud|skydrop|magiclinks|send\.now|vikingfile|buzzheavier|bzzhr|mcloud|dotflix|terabox|1024tera|hbplay|fuckingfast|goflix|sohojgyan|blogspot\.com\/p\/|workers\.dev|googleusercontent|\.r2\.dev|speedostream|vidsrc|\.mp4(?:\?|$)|\.m3u8(?:\?|$)|\.mkv(?:\?|$)/i;

async function scrapeWordpressSite(name, baseUrl, mode, ctx, extraSearchPath) {
  if (!baseUrl || !ctx.title) return [];
  const base = baseUrl.replace(/\/+$/, "");
  const hdrs = { "User-Agent": UA_DESKTOP, Referer: base + "/", Cookie: "xla=s4t; domain-alert=1" };
  const queries = buildSearchQueries(ctx.title, ctx.altTitles).slice(0, 2);
  let ranked = [];

  for (let qi = 0; qi < queries.length && !ranked.length; qi++) {
    const qEnc = encodeURIComponent(queries[qi] + (ctx.year ? (" " + ctx.year) : ""));
    const sUrl = extraSearchPath ? (base + extraSearchPath.replace("{q}", encodeURIComponent(queries[qi]))) : (mode === "json" ? (base + "/search.php?q=" + qEnc) : (base + "/?s=" + qEnc));
    try {
      const r = await httpText(sUrl, { timeout: 3800, headers: hdrs });
      let posts = [];
      if (mode === "json" && r.text.trim().startsWith("{")) {
        const j = JSON.parse(r.text);
        (j.hits || j.results || j.data || []).forEach(function (x) {
          const d = x.document || x;
          const u = toAbsolute(d.permalink || d.url || d.link || "", base + "/");
          if (u && (d.post_title || d.title)) posts.push({ url: u, title: d.post_title || d.title });
        });
      } else {
        const seenP = {};
        extractAnchors(r.text, base + "/").forEach(function (a) {
          if (seenP[a.href] || isBlockedAsset(a.href) || a.text.length < 2) return;
          if (/\/(?:category|tag|author|page|feed|wp-content)\//i.test(a.href)) return;
          const isSer = /season\s*\d|s\d{2}e\d{2}|\/series\//i.test(a.text + " " + a.href);
          if (ctx.type === "movie" && isSer) return;
          seenP[a.href] = 1;
          posts.push({ url: a.href, title: a.title || a.text, type: isSer ? "series" : "movie" });
        });
      }
      ranked = rankMatches(posts, ctx.title, function (p) { return p.title; }, { year: ctx.year, type: ctx.type, season: ctx.season, altTitles: ctx.altTitles }, 48, 2);
    } catch (_) {}
  }
  if (!ranked.length) return [];

  const out = [], seenU = {};
  await Promise.all(ranked.map(async function (entry) {
    try {
      const pr = await httpText(entry.item.url, { timeout: 3800, headers: hdrs });
      const html = pr.text;
      const seenH = {};
      const links = [];
      function pushLink(href, label) {
        if (!href || seenH[href] || isBlockedAsset(href)) return;
        if (!SITE_LINK_RE.test(href + " " + (label || ""))) return;
        seenH[href] = 1;
        links.push({ href: href, label: label || "" });
      }
      extractAnchors(html, entry.item.url).forEach(function (a) { pushLink(a.href, a.text); });
      extractIframes(html, entry.item.url).forEach(function (u) { pushLink(u, "Embed"); });
      extractVideoSources(html, entry.item.url).forEach(function (u) { pushLink(u, "Video"); });
      // Also scan inline script URLs (DramaVerse / HindiDrama / KatDrama / OlaMovies)
      (unescapeUrl(html).match(/https?:\/\/[^\s"'<>\\]+/gi) || []).slice(0, 60).forEach(function (raw) {
        if (/hubcloud|gamerxyt|gdflix|pixeldrain|xcloud|1024tera|terabox|sohojgyan|blogspot\.com\/p\/|drive\.olamovies|streamtape|voe\.|googleusercontent\.com/i.test(raw)) {
          pushLink(raw.replace(/[.,;)]+$/, ""), "");
        }
      });

      const epFilt = ctx.type === "series" ? links.filter(function (l) { return matchesEpisode(l.label + " " + l.href, ctx.season, ctx.episode); }) : [];
      const selected = (epFilt.length ? epFilt : links).slice(0, 5);
      const resBatches = await Promise.all(selected.map(function (l) {
        if (/blogspot\.com\/p\/|dramashindi|\/archives\/|katworld/i.test(l.href)) {
          return httpText(l.href, { timeout: 3500, headers: hdrs }).then(async function (ar) {
            const subLinks = extractAnchors(ar.text, l.href).filter(function (sa) { return !isBlockedAsset(sa.href) && SITE_LINK_RE.test(sa.href) && sa.href.indexOf("blogspot.com") < 0; });
            const sf = ctx.type === "series" ? subLinks.filter(function (sa) { return matchesEpisode(sa.text + " " + sa.href, ctx.season, ctx.episode); }) : [];
            const chosen = (sf.length ? sf : subLinks).slice(0, 3);
            const sb = await Promise.all(chosen.map(function (ca) { return resolveExtractorUrls(ca.href, l.href, 0, ca.text); }));
            return [].concat.apply([], sb);
          }).catch(function () { return []; });
        }
        return resolveExtractorUrls(l.href, entry.item.url, 0, l.label + " " + entry.item.title);
      }));
      [].concat.apply([], resBatches).forEach(function (rr) {
        if (!rr || !rr.url || seenU[rr.url]) return; seenU[rr.url] = 1;
        out.push({ provider: name, server: name + " • " + rr.server, quality: normalizeQuality(rr.quality + " " + entry.item.title), info: entry.matchedTitle + " • " + rr.server, url: rr.url, headers: rr.headers, matchScore: entry.score, matchedTitle: entry.matchedTitle });
      });
    } catch (_) {}
  }));
  return out;
}

const SITE_POOL = [
  // Dedicated Kotlin-ported sites (Tier 2)
  { name: "DramaVerse", url: "https://mydverse.com", mode: "html", tier: 2 },
  { name: "HindiDrama", url: "https://hindidrama.net", mode: "html", path: "/search.php?q={q}", tier: 2 },
  { name: "KatDrama", url: "https://katdrama.org", mode: "html", tier: 2 },
  { name: "India4Movies", url: "https://go4.india4movies.click", mode: "html", path: "/search/{q}/", tier: 2 },
  { name: "KMMovies", url: "https://kmmovies.casa", mode: "html", tier: 2 },
  { name: "SkymoviesHD", url: "https://new6.skymovieshd.clinic", mode: "html", path: "/search.php?search={q}&cat=All", tier: 2 },
  { name: "OlaMovies", url: "https://v6.olamovies.mov", mode: "html", path: "/search?q={q}", tier: 2 },
  { name: "Prmovies", url: "https://prmovies.style", mode: "html", tier: 2 },
  { name: "Prmovies Mirror", url: "https://prmovies.com.cv", mode: "html", tier: 2 },

  // JustPlay + MovieBox + Extra Mirrors (Tier 3)
  { name: "VegaMovies", url: "https://vegamovies.lease", mode: "json", tier: 3 },
  { name: "VegaMovies Mirror", url: "https://vegamovies.latino", mode: "html", tier: 3 },
  { name: "4KHDHub", url: "https://4khdhub.one", mode: "html", tier: 3 },
  { name: "HDHub4u", url: "https://new17.hdhub4u.cl", mode: "html", tier: 3 },
  { name: "UHDMovies", url: "https://uhdmovies.my", mode: "html", tier: 3 },
  { name: "MoviesDrive", url: "https://new3.moviesdrive.cyou", mode: "json", tier: 3 },
  { name: "Movies4u", url: "https://new6.movies4u.garden", mode: "html", tier: 3 },
  { name: "BollyFlix", url: "https://bollyflix3.asia", mode: "html", tier: 3 },
  { name: "TheMoviesFlix", url: "https://one.1moviesflix.lol", mode: "html", tier: 3 },
  { name: "TheMoviesFlix IN", url: "https://themoviesflix.in", mode: "html", tier: 3 },
  { name: "Multimovies", url: "https://m1.multimovies.bar", mode: "html", tier: 3 },
  { name: "Multimovies WTF", url: "https://multimovies.wtf", mode: "html", tier: 3 },
  { name: "ZinkMovies", url: "https://zinkmovies.com", mode: "html", tier: 3 },
  { name: "ZinkMovies VIP", url: "https://zinkmovies.vip", mode: "html", tier: 3 },
  { name: "Film4K", url: "https://film4k.net", mode: "html", tier: 3 },
  { name: "Film4K PL", url: "https://film4k.pl", mode: "html", tier: 3 },
  { name: "AllMovieLand", url: "https://allmovieland.art", mode: "html", tier: 3 },
  { name: "Prmovies Press", url: "https://prmovies.press", mode: "html", tier: 3 },
  { name: "KDramaSmaza", url: "https://kdramasmaza.net", mode: "html", tier: 3 },
  { name: "YodesiTV", url: "https://yodesitv.org.in", mode: "html", tier: 3 },
  { name: "AnimeWorld", url: "https://watchanimeworld.top", mode: "html", tier: 3 },
  { name: "HindMoviez", url: "https://v3.hindmovie.im", mode: "html", tier: 3 },
  { name: "MovieLinkBD", url: "https://utdyd7.movielinkbd.de", mode: "html", tier: 3 },
  { name: "HiCine", url: "https://hicine.com", mode: "html", tier: 3 },
  { name: "NetNaija", url: "https://netnaija.film", mode: "html", tier: 3 }
];

// =========================================================================
// MAIN NUVIO SCRAPER ENTRYPOINT
// Supports:
//   getStreams(tmdbId, mediaType, seasonNum, episodeNum)
//   getStreams({ tmdbId, type, mediaType, season, episode, imdbId, title, year })
// =========================================================================

async function getStreams(arg1, arg2, arg3, arg4) {
  try {
    let rawId = "", rawType = "movie", season = 1, episode = 1;
    let manualTitle = "", manualYear = "", manualImdb = "";

    if (arg1 && typeof arg1 === "object") {
      rawId = arg1.tmdbId || arg1.id || arg1.imdbId || "";
      rawType = arg1.mediaType || arg1.type || "movie";
      season = Number(arg1.season || arg1.seasonNum) || 1;
      episode = Number(arg1.episode || arg1.episodeNum) || 1;
      manualTitle = arg1.title || "";
      manualYear = arg1.year || "";
      manualImdb = arg1.imdbId || "";
    } else {
      rawId = arg1;
      rawType = arg2 || "movie";
      season = Number(arg3) || 1;
      episode = Number(arg4) || 1;
    }

    const meta = await resolveMeta(rawId, rawType);
    const ctx = {
      tmdbId: meta.tmdbId || (/^\d+$/.test(String(rawId)) ? String(rawId) : ""),
      imdbId: meta.imdbId || manualImdb,
      title: meta.title || manualTitle,
      year: meta.year || manualYear,
      altTitles: meta.altTitles || [],
      type: meta.type,
      season: meta.type === "series" ? Math.max(1, season) : 0,
      episode: meta.type === "series" ? Math.max(1, episode) : 0
    };

    if (!ctx.title && !ctx.tmdbId) return [];

    const tasks = [
      // Tier 1: Fast direct APIs (0ms)
      { tier: 1, run: function () { return provNetMirror(ctx); } },
      { tier: 1, run: function () { return provFlixQuest(ctx); } },
      { tier: 1, run: function () { return provVixSrc(ctx); } },
      { tier: 1, run: function () { return provSflixAndRK(ctx); } },
      { tier: 1, run: function () { return provMovieBox(ctx); } },
      { tier: 1, run: function () { return provCastle(ctx); } },
      { tier: 1, run: function () { return provMxPlayer(ctx); } },
      { tier: 1, run: function () { return provPlayDramaFlix(ctx); } },
      { tier: 1, run: function () { return provToonPlay(ctx); } },
      { tier: 1, run: function () { return provPlay4u(ctx); } },
      { tier: 1, run: function () { return provDashReels(ctx); } },
      { tier: 1, run: function () { return provYouTube(ctx); } },
      { tier: 1, run: function () { return provAniVortex(ctx); } },
      // Tier 2: Dramacool + dedicated Kotlin HTML sites (100ms)
      { tier: 2, run: function () { return provDramacool(ctx); } }
    ];

    SITE_POOL.forEach(function (site) {
      tasks.push({
        tier: site.tier,
        run: function () { return scrapeWordpressSite(site.name, site.url, site.mode, ctx, site.path); }
      });
    });

    const found = [];
    await withTimeout(
      Promise.all(tasks.map(async function (t) {
        if (t.tier === 2) await sleep(100);
        else if (t.tier === 3) await sleep(220);
        try {
          const rows = await t.run();
          if (Array.isArray(rows) && rows.length) {
            for (let i = 0; i < rows.length; i++) found.push(rows[i]);
          }
        } catch (_) {}
      })),
      GLOBAL_DEADLINE_MS,
      null
    );

    const seen = {};
    const ranked = [];
    for (let i = 0; i < found.length; i++) {
      const it = found[i];
      const url = it && String(it.url || "").trim();
      if (!url || !/^https?:\/\//i.test(url) || isBlockedAsset(url) || seen[url]) continue;
      seen[url] = 1;
      const fmt = detectFormat(url);
      const q = it.quality || "HD";
      const matchTag = it.matchedTitle ? ("\nMatch: " + it.matchedTitle + (it.matchScore ? (" (" + it.matchScore + "%)") : "")) : "";
      const stream = {
        name: (it.server || it.provider || "MovieFox") + " • " + q,
        title: (it.info || it.provider || "MovieFox") + matchTag,
        url: url,
        quality: q,
        type: fmt,
        headers: it.headers && typeof it.headers === "object" ? it.headers : {}
      };
      const score = qualityScore(q) + Math.min(40, Math.round((Number(it.matchScore) || 60) * 0.35));
      ranked.push({ score: score, stream: stream });
    }

    ranked.sort(function (a, b) { return b.score - a.score; });
    return ranked.map(function (x) { return x.stream; });
  } catch (_) {
    return [];
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { getStreams: getStreams };
}
if (typeof globalThis !== "undefined") {
  globalThis.getStreams = getStreams;
}

