// Reads the picture size and the duration from a video header (MP4, MOV, WebM, MKV, AVI). Never changes the file.
const fs = require('node:fs');
const SHORT_LIMIT = 180;

function read(f, pos, n) { const b = Buffer.alloc(n), got = fs.readSync(f, b, 0, n, pos); return b.subarray(0, got); }
function* boxes(b, i = 0, end = b.length) {
  while (i + 8 <= end) {
    let n = b.readUInt32BE(i), h = 8; if (n === 1) { n = Number(b.readBigUInt64BE(i + 8)); h = 16; } if (n === 0) n = end - i;
    if (n < h || i + n > end) return;
    yield { name: b.toString('latin1', i + 4, i + 8), start: i + h, end: i + n }; i += n;
  }
}
function mp4(f, size) {
  let pos = 0, moov;
  for (let i = 0; i < 10000 && pos + 8 <= size; i++) {
    const e = read(f, pos, 16); let n = e.readUInt32BE(0), h = 8; if (n === 1) { n = Number(e.readBigUInt64BE(8)); h = 16; } if (n === 0) n = size - pos;
    if (n < h) return null;
    if (e.toString('latin1', 4, 8) === 'moov') { if (n > 64e6) return null; moov = read(f, pos + h, n - h); break; }
    pos += n;
  }
  if (!moov) return null;
  const r = {}, child = (x, name) => [...boxes(moov, x.start, x.end)].find(b => b.name === name);
  for (const x of boxes(moov)) {
    if (x.name === 'mvhd') { const v = moov[x.start], d = x.start + (v ? 20 : 12); r.duration = (v ? Number(moov.readBigUInt64BE(d + 4)) : moov.readUInt32BE(d + 4)) / moov.readUInt32BE(d); }
    if (x.name !== 'trak' || r.width) continue;
    const mdia = child(x, 'mdia'), hdlr = mdia && child(mdia, 'hdlr'), tkhd = child(x, 'tkhd');
    if (!hdlr || !tkhd || moov.toString('latin1', hdlr.start + 8, hdlr.start + 12) !== 'vide') continue;
    const m = tkhd.start + (moov[tkhd.start] ? 52 : 40), w = moov.readUInt32BE(m + 36) / 65536, h = moov.readUInt32BE(m + 40) / 65536;
    const rotated = moov.readInt32BE(m) === 0 && moov.readInt32BE(m + 16) === 0;       // filmed with the phone turned
    [r.width, r.height] = rotated ? [h, w] : [w, h];
  }
  return r;
}
function mkv(f, size) {
  const b = read(f, 0, Math.min(size, 8e6)), r = {}, shown = {};
  const vint = (i, keep) => { let n = 1, m = 0x80; while (n <= 8 && !(b[i] & m)) { n++; m >>= 1; } let v = keep ? b[i] : b[i] & (m - 1), ones = v === m - 1; for (let k = 1; k < n; k++) { v = v * 256 + b[i + k]; ones &&= b[i + k] === 255; } return { v, n, unknown: ones }; };
  const uint = (i, n) => { if (n > 8) return NaN; let v = 0; for (let k = 0; k < n; k++) v = v * 256 + b[i + k]; return v; };
  let scale = 1e6, duration;
  (function walk(i, end) {
    while (i + 2 < end) {
      const id = vint(i, true), t = vint(i + id.n), d = i + id.n + t.n, n = t.unknown ? end - d : t.v, x = Math.min(d + n, end);
      if ([0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0].includes(id.v)) walk(d, x);
      else if (id.v === 0x2ad7b1) scale = uint(d, n);
      else if (id.v === 0x4489) duration = n === 4 ? b.readFloatBE(d) : b.readDoubleBE(d);
      else if (id.v === 0xb0) r.width ??= uint(d, n);
      else if (id.v === 0xba) r.height ??= uint(d, n);
      else if (id.v === 0x54b0) shown.w ??= uint(d, n);
      else if (id.v === 0x54ba) shown.h ??= uint(d, n);
      i = d + n;
    }
  })(0, b.length);
  if (shown.w && shown.h) { r.width = shown.w; r.height = shown.h; }
  if (duration) r.duration = duration * scale / 1e9;
  return r;
}
function avi(f) {
  const b = read(f, 0, 4096), i = b.indexOf('avih') + 8; if (i < 8) return null;
  return { duration: b.readUInt32LE(i) * b.readUInt32LE(i + 16) / 1e6, width: b.readUInt32LE(i + 32), height: b.readUInt32LE(i + 36) };
}
// Tells what YouTube will make of the video. YouTube alone decides: vertical or square, and 3 minutes at most = Short.
function probe(file, type) {
  let r = null; const f = fs.openSync(file);
  try { const size = fs.fstatSync(f).size; r = type === 'video/webm' ? mkv(f, size) : type === 'video/x-msvideo' ? avi(f) : mp4(f, size); } catch {} finally { fs.closeSync(f); }
  const good = n => Number.isFinite(n) && n > 0, shape = r && good(r.width) && good(r.height) ? (r.height > r.width ? 'vertical' : r.height === r.width ? 'square' : 'horizontal') : null, duration = r && good(r.duration) ? r.duration : null;
  const m = { width: shape && Math.round(r.width), height: shape && Math.round(r.height), shape, duration_s: duration && +duration.toFixed(2) };
  if (shape === 'horizontal') return { ...m, youtube_format: 'video', reason: 'It is horizontal.' };
  if (duration > SHORT_LIMIT) return { ...m, youtube_format: 'video', reason: `It is ${(duration - SHORT_LIMIT).toFixed(1)} s over 3 minutes.` };
  if (shape && duration) return { ...m, youtube_format: 'short', reason: `It is ${shape} and 3 minutes long at most.` };
  return { ...m, youtube_format: 'unknown', reason: 'The file does not state its shape or duration.' };
}
module.exports = { probe };
