// Real small videos made with ffmpeg (skipped when ffmpeg is missing): the announced format must be right.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawnSync } = require('node:child_process');
const { probe } = require('../src/probe');
const skip = spawnSync('ffmpeg', ['-version']).error ? 'ffmpeg missing' : false, d = fs.mkdtempSync(path.join(os.tmpdir(), 'fmt-')); test.after(() => fs.rmSync(d, { recursive: true, force: true }));
function clip(name, size, duration, extra = []) {
  const c = path.join(d, name), r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=s=${size}:r=5:d=${duration}`, '-f', 'lavfi', '-i', `sine=d=${duration}`, '-shortest', '-pix_fmt', 'yuv420p', ...extra, c]); assert.equal(r.status, 0, String(r.stderr)); return c;
}
const M = 'video/mp4', W = 'video/webm';
test('shape and duration', { skip }, () => {
  for (const [name, size, duration, type, expected, extra] of [['v.mp4', '108x192', 10, M, 'short'], ['fast.mp4', '108x192', 10, M, 'short', ['-movflags', '+faststart']], ['c.mov', '100x100', 10, 'video/quicktime', 'short'], ['h.mp4', '192x108', 10, M, 'video'],
    ['exact.mp4', '108x192', 180, M, 'short'], ['long.mp4', '108x192', 181, M, 'video'], ['v.mkv', '108x192', 10, W, 'short'], ['long.mkv', '108x192', 185, W, 'video'], ['h.webm', '192x108', 5, W, 'video'], ['v.avi', '108x192', 10, 'video/x-msvideo', 'short']]) {
    const m = probe(clip(name, size, duration, extra), type); assert.equal(m.youtube_format, expected, name + JSON.stringify(m)); assert.ok(Math.abs(m.duration_s - duration) < 0.3, name + m.duration_s); assert.equal(`${m.width}x${m.height}`, size, name);
  }
  const t = path.join(d, 'rotated.mp4'), r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-display_rotation', '90', '-i', path.join(d, 'h.mp4'), '-c', 'copy', t]); assert.equal(r.status, 0, String(r.stderr)); assert.equal(probe(t, M).shape, 'vertical');
  fs.writeFileSync(path.join(d, 'x.mp4'), Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from('ftyp'), Buffer.alloc(99, 255)])); assert.equal(probe(path.join(d, 'x.mp4'), M).youtube_format, 'unknown');
});
