// Text of a video. The user's own videos: official API. Other videos: public captions, through an
// unofficial route that YouTube sometimes refuses; in that case we say so and do not try to get around it.
const G = require('./google');
const { UserError, urls } = require('./store');

function parseSrt(srt) {
  return srt.replace(/\r/g, '').split(/\n\n+/).flatMap(b => {
    const m = /(\d+):(\d+):(\d+)[,.]\d+ --> [^\n]*\n([\s\S]+)/.exec(b);
    return m ? [{ t: m[1] * 3600 + m[2] * 60 + +m[3], text: m[4].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() }] : [];
  });
}
const parseJson3 = j => (j.events || []).flatMap(e => {
  const text = (e.segs || []).map(s => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
  return text ? [{ t: Math.floor((e.tStartMs || 0) / 1000), text }] : [];
});
// The requested language first, and hand-written rather than automatic.
function choose(tracks, language) {
  const short = l => l.toLowerCase().split('-')[0];
  const score = p => (language && short(p.language) === short(language) ? 2 : 0) + (p.auto ? 0 : 1);
  return [...tracks].sort((a, b) => score(b) - score(a))[0];
}
async function own(video, language) {
  const tracks = ((await G.api('captions', { part: 'snippet', videoId: video })).items || []).filter(c => c.snippet.status === 'serving')
    .map(c => ({ id: c.id, language: c.snippet.language, auto: c.snippet.trackKind.toLowerCase() === 'asr' }));
  if (!tracks.length) throw new UserError('This video has no captions yet.');
  const track = choose(tracks, language);
  return { tracks, track, lines: parseSrt(await G.text('captions/' + track.id, { tfmt: 'srt' })) };
}
const BLOCKED = 'YouTube refuses to give the text of this video for now. Try again later, or copy the transcript from the video page.';
async function others(video, language) {
  const get = async (url, o) => { try { const r = await fetch(url, { ...o, signal: AbortSignal.timeout(20e3) }); return r.ok ? await r.json() : null; } catch { return null; } };
  const j = await get(urls.site + '/youtubei/v1/player?prettyPrint=false', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoId: video, context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 30, hl: 'en' } } }) });
  const status = j?.playabilityStatus?.status;
  if (!j || status === 'LOGIN_REQUIRED') throw new UserError(BLOCKED);
  if (status !== 'OK') throw new UserError('This video cannot be played (private, deleted or restricted).');
  const tracks = (j.captions?.playerCaptionsTracklistRenderer?.captionTracks || []).map(c => ({ url: c.baseUrl, language: c.languageCode, auto: c.kind === 'asr' }));
  if (!tracks.length) throw new UserError('This video has no captions.');
  const track = choose(tracks, language), u = new URL(track.url, urls.site);
  if (u.origin !== new URL(urls.site).origin) throw new UserError(BLOCKED);
  u.searchParams.set('fmt', 'json3');
  const t = await get(u); if (!t) throw new UserError(BLOCKED);
  return { tracks, track, lines: parseJson3(t) };
}
module.exports = { own, others };
