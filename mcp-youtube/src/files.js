// Recognizes a video or an image on the computer before sending it. Any other file is refused.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { UserError } = require('./store');
const { probe } = require('./probe');

const GB = 1024 ** 3, MAX = { video: 256 * GB, thumbnail: 50 * 1024 ** 2 };
function detect(b, kind) {
  const a = b.toString('latin1', 4, 8);
  if (kind === 'thumbnail') return b.readUInt32BE(0) === 0x89504e47 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : null;
  if (a === 'ftyp') return b.toString('latin1', 8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  if (['moov', 'mdat', 'wide', 'free'].includes(a)) return 'video/quicktime';
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 11) === 'AVI') return 'video/x-msvideo';
  return null;
}
function open(file, kind) {
  let p = file.trim(); if (/^~[\\/]/.test(p)) p = path.join(os.homedir(), p.slice(2));
  if (!path.isAbsolute(p)) throw new UserError('Give the full path of the file, for example /home/me/Videos/film.mp4 or C:\\Users\\me\\Videos\\film.mp4.');
  let s; try { p = fs.realpathSync(p); s = fs.statSync(p); } catch { throw new UserError('File not found. Check the path.'); }
  const allowed = process.env.YOUTUBE_MCP_ALLOWED_DIR?.trim();
  if (allowed && !allowed.startsWith('${')) {
    let root; try { root = fs.realpathSync(allowed); } catch { throw new UserError('The allowed folder set in the settings does not exist.'); }
    const r = path.relative(root, p); if (!r || r.split(path.sep)[0] === '..' || path.isAbsolute(r)) throw new UserError(`Only files inside ${root} can be sent.`);
  }
  if (!s.isFile() || s.size < 16) throw new UserError('This is not a usable file.');
  if (s.size > MAX[kind]) throw new UserError(`File too large (maximum ${kind === 'video' ? '256 GB' : '50 MB'}).`);
  const b = Buffer.alloc(16); let f;
  try { f = fs.openSync(p, 'r'); fs.readSync(f, b, 0, 16, 0); } catch { throw new UserError('This file cannot be read.'); } finally { if (f !== undefined) fs.closeSync(f); }
  const type = detect(b, kind);
  if (!type) throw new UserError(kind === 'video' ? 'This file is not a recognized video (MP4, MOV, WebM, MKV, AVI).' : 'This file is not a PNG or JPG image.');
  return { path: p, size: s.size, type, ...(kind === 'video' && { info: probe(p, type) }) };
}
module.exports = { open };
