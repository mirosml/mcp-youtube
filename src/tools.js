// The tools offered to the AI.
const G = require('./google');
const F = require('./files');
const C = require('./captions');
const { UserError } = require('./store');

// --- Helpers
function videoId(s) {
  s = s.trim(); if (/^[\w-]{11}$/.test(s)) return s;
  const m = /(?:youtu\.be\/|[?&]v=|\/(?:shorts|live|embed)\/)([\w-]{11})(?![\w-])/.exec(s);
  if (!m) throw new UserError(`Video not recognized: ${s.slice(0, 80)}`);
  return m[1];
}
function playlistId(s) {
  const m = /[?&]list=([\w-]+)/.exec(s) || /^([\w-]{2,64})$/.exec(s.trim());
  if (!m) throw new UserError('Playlist not recognized.');
  return m[1];
}
function channelFilter(s) {
  s = s.trim();
  let m = /(?:^|\/channel\/)(UC[\w-]{22})(?![\w-])/.exec(s); if (m) return { id: m[1] };
  m = /(?:^|youtube\.com\/)@([^\s\/?#]{3,60})/.exec(s);
  if (m) try { return { forHandle: '@' + decodeURIComponent(m[1]) }; } catch {}
  throw new UserError('Channel not recognized. Give its address, its @handle or its UC… identifier.');
}
const num = v => v === undefined ? null : Number(v);
const videoUrl = id => `https://www.youtube.com/watch?v=${id}`, playlistUrl = id => `https://www.youtube.com/playlist?list=${id}`;
const clock = s => (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, '0') + ':' + String(s % 60).padStart(2, '0');
function duration(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || '');
  return m ? clock((m[1] || 0) * 86400 + (m[2] || 0) * 3600 + (m[3] || 0) * 60 + +(m[4] || 0)) : null;
}
const isoDay = (s, name) => { if (!/^\d{4}-\d\d-\d\d$/.test(s) || Number.isNaN(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) throw new UserError(`${name}: date expected as YYYY-MM-DD.`); return s; };
function schedule(s) {
  const t = Date.parse(s);
  if (!/T.*(Z|[+-]\d\d:\d\d)$/.test(s) || Number.isNaN(t)) throw new UserError('Publication date expected with its time zone, for example 2027-01-15T18:00:00+01:00.');
  if (t < Date.now() + 60e3) throw new UserError('The publication date is already past.');
  return new Date(t).toISOString();
}
const noBrackets = (s, name) => { if (/[<>]/.test(s)) throw new UserError(`${name}: YouTube forbids the characters < and >.`); return s; };
function checkDetails({ title, description, tags }) {
  if (title !== undefined && !noBrackets(title, 'Title').trim()) throw new UserError('The title is empty.');
  if (description !== undefined && Buffer.byteLength(noBrackets(description, 'Description')) > 5000) throw new UserError('Description too long (5000 bytes at most).');
  if (tags && tags.reduce((n, t) => n + t.length + (t.includes(' ') ? 3 : 1), 0) > 500) throw new UserError('Too many tags (500 characters in total at most).');
}
const asChannel = c => ({ id: c.id, name: c.snippet.title, url: 'https://www.youtube.com/' + (c.snippet.customUrl || 'channel/' + c.id), description: c.snippet.description?.slice(0, 1000), created: c.snippet.publishedAt,
  subscribers: c.statistics?.hiddenSubscriberCount ? 'hidden' : num(c.statistics?.subscriberCount), views: num(c.statistics?.viewCount), videos: num(c.statistics?.videoCount) });
const asVideo = (v, full) => ({ id: v.id, title: v.snippet.title, url: videoUrl(v.id), channel: v.snippet.channelTitle, published: v.snippet.publishedAt, duration: duration(v.contentDetails?.duration),
  views: num(v.statistics?.viewCount), likes: num(v.statistics?.likeCount), comments: num(v.statistics?.commentCount), privacy: v.status?.privacyStatus, scheduled: v.status?.publishAt,
  ...(full && { description: v.snippet.description, tags: v.snippet.tags, category: v.snippet.categoryId, made_for_kids: v.status?.madeForKids, processing: v.status?.uploadStatus, captions: v.contentDetails?.caption === 'true' }) });
const asComment = c => ({ id: c.id, author: c.snippet.authorDisplayName, text: c.snippet.textDisplay, date: c.snippet.publishedAt, likes: c.snippet.likeCount });
const asPlaylist = p => ({ id: p.id, title: p.snippet.title, description: p.snippet.description, privacy: p.status?.privacyStatus, videos: p.contentDetails?.itemCount, url: playlistUrl(p.id) });
async function fetchVideos(ids, full) {
  if (!ids.length) return [];
  const r = await G.api('videos', { part: 'snippet,contentDetails,statistics,status', id: ids.join(','), maxResults: 50 });
  const byId = new Map((r.items || []).map(v => [v.id, asVideo(v, full)]));
  return ids.map(id => byId.get(id)).filter(Boolean);
}
async function playlistItems(id, max = 25, page) {
  const r = await G.api('playlistItems', { part: 'snippet,contentDetails', playlistId: id, maxResults: max, pageToken: page });
  const info = new Map((await fetchVideos([...new Set(r.items.map(i => i.contentDetails.videoId))])).map(v => [v.id, v]));
  return { total: r.pageInfo?.totalResults, videos: r.items.map(i => ({ position: i.snippet.position + 1, ...(info.get(i.contentDetails.videoId) || { id: i.contentDetails.videoId, title: i.snippet.title }) })), next_page: r.nextPageToken };
}
const mine = async part => { const c = (await G.api('channels', { part, mine: true })).items?.[0]; if (!c) throw new UserError(G.RECONNECT); return c; };

// --- Reading
const my_channel = async () => asChannel(await mine('snippet,statistics'));
async function search({ query, type = 'video', order = 'relevance', length, since, channel, max = 10, page }) {
  if (length && type !== 'video') throw new UserError('The length filter only works for videos.');
  let channelId;
  if (channel) { const f = channelFilter(channel); channelId = f.id || (await G.api('channels', { part: 'id', ...f })).items?.[0]?.id; if (!channelId) throw new UserError('Channel not found.'); }
  const r = await G.api('search', { part: 'snippet', q: query, channelId, type, order: order === 'views' ? 'viewCount' : order, videoDuration: length, publishedAfter: since && isoDay(since, 'since') + 'T00:00:00Z', maxResults: max, pageToken: page });
  const ids = r.items.map(i => i.id.videoId || i.id.channelId || i.id.playlistId);
  let results;
  if (type === 'video') results = await fetchVideos(ids);
  else if (type === 'channel') results = ids.length ? ((await G.api('channels', { part: 'snippet,statistics', id: ids.join(',') })).items || []).map(asChannel) : [];
  else results = r.items.map(i => ({ id: i.id.playlistId, title: i.snippet.title, channel: i.snippet.channelTitle, url: playlistUrl(i.id.playlistId) }));
  return { results, next_page: r.nextPageToken };
}
async function get_videos({ videos }) {
  const ids = [...new Set(videos.map(videoId))], found = await fetchVideos(ids, true);
  return { videos: found, not_found: ids.filter(i => !found.some(t => t.id === i)) };
}
async function get_channel({ channel, max = 10, page }) {
  const c = (await G.api('channels', { part: 'snippet,statistics,contentDetails', ...channelFilter(channel) })).items?.[0];
  if (!c) throw new UserError('Channel not found.');
  return { ...asChannel(c), latest_videos: Number(c.statistics?.videoCount) ? await playlistItems(c.contentDetails.relatedPlaylists.uploads, max, page) : { videos: [] } };
}
async function my_videos({ max = 25, page }) {
  const uploaded = (await mine('contentDetails')).contentDetails.relatedPlaylists.uploads;
  // YouTube answers "not found" as long as nothing was ever uploaded.
  try { return await playlistItems(uploaded, max, page); } catch (e) { if (e instanceof UserError && e.code === 404 && !page) return { total: 0, videos: [] }; throw e; }
}
async function get_comments({ video, order = 'newest', held = false, max = 20, page }) {
  const r = await G.api('commentThreads', { part: 'snippet,replies', ...(video ? { videoId: videoId(video) } : { allThreadsRelatedToChannelId: (await mine('id')).id }), order: order === 'newest' ? 'time' : 'relevance',
    moderationStatus: held ? 'heldForReview' : undefined, textFormat: 'plainText', maxResults: max, pageToken: page });
  return { comments: r.items.map(t => ({ ...asComment(t.snippet.topLevelComment), video: t.snippet.videoId, reply_count: t.snippet.totalReplyCount, replies: (t.replies?.comments || []).map(asComment) })), next_page: r.nextPageToken };
}
const CHUNK = 40000;
async function get_transcript({ video, language, timestamps = false, part = 1 }) {
  const id = videoId(video), v = (await G.api('videos', { part: 'snippet', id })).items?.[0];
  if (!v) throw new UserError('Video not found.');
  const r = await (v.snippet.channelId === G.channel()?.id ? C.own : C.others)(id, language || v.snippet.defaultAudioLanguage);
  const text = r.lines.map(l => timestamps ? `[${clock(l.t)}] ${l.text}` : l.text).join(timestamps ? '\n' : ' '), parts = Math.max(1, Math.ceil(text.length / CHUNK));
  if (part > parts) throw new UserError(`There ${parts === 1 ? 'is only 1 part' : `are only ${parts} parts`}.`);
  return { title: v.snippet.title, channel: v.snippet.channelTitle, language: r.track.language, automatic: r.track.auto, available_languages: [...new Set(r.tracks.map(t => t.language))], part, parts, text: text.slice((part - 1) * CHUNK, part * CHUNK) };
}
const ALL = 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost,likes,comments,shares', VIEWS = 'views,estimatedMinutesWatched';
const BREAKDOWNS = {
  total: { metrics: ALL }, day: { metrics: ALL, dimensions: 'day', sort: 'day' }, video: { metrics: ALL, dimensions: 'video', sort: '-views', maxResults: 50 },
  country: { metrics: VIEWS + ',averageViewDuration', dimensions: 'country', sort: '-views', maxResults: 50 }, source: { metrics: VIEWS, dimensions: 'insightTrafficSourceType', sort: '-views' },
  search_terms: { metrics: VIEWS, dimensions: 'insightTrafficSourceDetail', sort: '-views', maxResults: 25, filter: 'insightTrafficSourceType==YT_SEARCH' },
  device: { metrics: VIEWS, dimensions: 'deviceType', sort: '-views' }, audience: { metrics: 'viewerPercentage', dimensions: 'ageGroup,gender' },
  format: { metrics: VIEWS + ',averageViewDuration', dimensions: 'creatorContentType' }, retention: { metrics: 'audienceWatchRatio,relativeRetentionPerformance', dimensions: 'elapsedVideoTimeRatio' },
};
const NAMES = { estimatedMinutesWatched: 'minutes_watched', averageViewDuration: 'average_duration_s', averageViewPercentage: 'percentage_viewed', subscribersGained: 'subscribers_gained', subscribersLost: 'subscribers_lost',
  insightTrafficSourceType: 'source', insightTrafficSourceDetail: 'search_term', deviceType: 'device', ageGroup: 'age', viewerPercentage: 'percentage', creatorContentType: 'format', elapsedVideoTimeRatio: 'moment', audienceWatchRatio: 'share_still_watching', relativeRetentionPerformance: 'compared_to_similar_videos' };
async function get_stats({ start, end, by = 'total', video }) {
  const ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), from = start ? isoDay(start, 'start') : ago(28), to = end ? isoDay(end, 'end') : ago(0);
  if (from > to) throw new UserError('The start is after the end.');
  if (by === 'retention' && !video) throw new UserError('Retention needs a video.');
  if (by === 'video' && video) throw new UserError('For a single video, choose another breakdown (total, day…).');
  const { filter, ...q } = BREAKDOWNS[by];
  const r = await G.analytics({ startDate: from, endDate: to, ...q, filters: [video && 'video==' + videoId(video), filter].filter(Boolean).join(';') });
  const rows = (r.rows || []).map(l => Object.fromEntries(l.map((v, i) => [NAMES[r.columnHeaders[i].name] || r.columnHeaders[i].name, v])));
  if (by === 'video' && rows.length) { const t = new Map((await fetchVideos(rows.map(l => l.video))).map(v => [v.id, v.title])); for (const l of rows) l.title = t.get(l.video) ?? '(deleted)'; }
  return { start: from, end: to, by, rows, note: rows.length ? 'YouTube gives these figures 2 to 3 days late.' : 'No figures for this period (usual delay: 2 to 3 days).' };
}

// --- Uploading
const uploads = [], reserved = new Set();            // kept in memory: they disappear when the AI app closes the server
const inspect_video = ({ path }) => { const f = F.open(path, 'video'); return { path: f.path, mb: +(f.size / 1e6).toFixed(1), ...f.info }; };
const get_uploads = () => ({ uploads: uploads.slice(-20).reverse(), note: 'Only uploads made since the AI app was opened. For the others, see my_videos.' });
async function upload_video(p) {
  const f = F.open(p.path, 'video'), actual = f.info.youtube_format;
  if (reserved.has(f.path)) throw new UserError('This video is already being uploaded.');
  checkDetails(p);
  const privacy = p.privacy ?? 'private';
  if (p.publish_at && privacy !== 'private') throw new UserError('To schedule a video, leave privacy on private: YouTube makes it public at the chosen date.');
  const details = { snippet: { title: p.title, description: p.description ?? '', tags: p.tags, categoryId: p.category ?? '22', defaultLanguage: p.language, defaultAudioLanguage: p.language },
    status: { privacyStatus: privacy, publishAt: p.publish_at && schedule(p.publish_at), selfDeclaredMadeForKids: p.made_for_kids, containsSyntheticMedia: p.realistic_ai_content },
    ...(p.paid_promotion !== undefined && { paidProductPlacementDetails: { hasPaidProductPlacement: p.paid_promotion } }) };
  reserved.add(f.path);
  let u;
  try {
    const session = await G.openUpload({ part: Object.keys(details).join(','), notifySubscribers: p.notify_subscribers ?? true }, details, f.size, f.type);
    u = { path: f.path, title: p.title, privacy, youtube_format: actual, state: 'uploading', progress: '0%', started: new Date().toISOString() };
    uploads.push(u);
    const work = G.uploadVideo(session, f.path, f.size, f.type, n => { u.progress = Math.floor(n / f.size * 100) + '%'; }).then(v => {
      Object.assign(u, { state: 'done', progress: '100%', video: v.id, url: videoUrl(v.id), privacy: v.status?.privacyStatus ?? privacy });
    }, e => { if (!(e instanceof UserError)) console.error(e); Object.assign(u, { state: 'failed', error: e instanceof UserError ? e.message : 'Problem during the upload. Check with my_videos.' }); }).finally(() => reserved.delete(f.path));
    let timer; await Promise.race([work, new Promise(ok => { timer = setTimeout(ok, 25e3); })]); clearTimeout(timer);
  } catch (e) { reserved.delete(f.path); throw e; }
  if (u.state === 'failed') throw new UserError(u.error);
  const warning = actual === 'unknown' ? 'The format cannot be predicted: check on YouTube.' : actual !== p.format ? `You chose ${p.format}, but YouTube will make it a ${actual === 'short' ? 'Short' : 'regular video'}. ${f.info.reason} Tell the user.` : undefined;
  return { ...u, warning, note: u.state === 'done' ? 'YouTube still processes the video for a few minutes.' : 'The upload continues. Follow it with get_uploads.' };
}

// --- Managing the channel
async function update_video(p) {
  checkDetails(p);
  const inSnippet = ['title', 'description', 'tags', 'category'], inStatus = ['privacy', 'publish_at', 'made_for_kids', 'realistic_ai_content'], given = names => names.some(n => p[n] !== undefined);
  if (!given([...inSnippet, ...inStatus])) throw new UserError('Nothing to change.');
  const id = videoId(p.video), v = (await G.api('videos', { part: 'snippet,status', id })).items?.[0];
  if (!v) throw new UserError('Video not found.');
  if (v.snippet.channelId !== G.channel()?.id) throw new UserError('This video is not on your channel.');
  // YouTube erases any missing field: the current values are sent back along with the new ones.
  const body = { id }, keep = (o, names) => Object.fromEntries(names.filter(n => o[n] !== undefined).map(n => [n, o[n]]));
  if (given(inSnippet)) body.snippet = { ...keep(v.snippet, ['title', 'description', 'tags', 'categoryId', 'defaultLanguage', 'defaultAudioLanguage']), ...(p.title !== undefined && { title: p.title }), ...(p.description !== undefined && { description: p.description }), ...(p.tags && { tags: p.tags }), ...(p.category && { categoryId: p.category }) };
  if (given(inStatus)) {
    const s = keep(v.status, ['privacyStatus', 'publishAt', 'embeddable', 'license', 'publicStatsViewable', 'selfDeclaredMadeForKids', 'containsSyntheticMedia']);
    if (p.privacy) { s.privacyStatus = p.privacy; delete s.publishAt; }
    if (p.publish_at) { if (s.privacyStatus !== 'private') throw new UserError('Only a private video can be scheduled.'); s.publishAt = schedule(p.publish_at); }
    if (s.publishAt && Date.parse(s.publishAt) < Date.now()) delete s.publishAt;
    if (p.made_for_kids !== undefined) s.selfDeclaredMadeForKids = p.made_for_kids;
    if (p.realistic_ai_content !== undefined) s.containsSyntheticMedia = p.realistic_ai_content;
    body.status = s;
  }
  await G.api('videos', { part: Object.keys(body).filter(k => k !== 'id').join(',') }, 'PUT', body);
  return (await fetchVideos([id], true))[0];
}
async function set_thumbnail({ video, path }) { const f = F.open(path, 'thumbnail'); await G.thumbnail(videoId(video), f.path, f.type); return { ok: true }; }
async function post_comment({ video, reply_to, text }) {
  if (!video === !reply_to) throw new UserError('Give either video (new comment) or reply_to (reply).');
  if (reply_to) return asComment(await G.api('comments', { part: 'snippet' }, 'POST', { snippet: { parentId: reply_to.split('.')[0], textOriginal: text } }));
  return asComment((await G.api('commentThreads', { part: 'snippet' }, 'POST', { snippet: { videoId: videoId(video), topLevelComment: { snippet: { textOriginal: text } } } })).snippet.topLevelComment);
}
async function moderate_comments({ comments, action }) {
  await G.api('comments/setModerationStatus', { id: comments.join(','), moderationStatus: { approve: 'published', reject: 'rejected', hold: 'heldForReview' }[action] }, 'POST'); return { ok: true };
}

// --- Playlists
async function my_playlists({ max = 50, page }) { const r = await G.api('playlists', { part: 'snippet,status,contentDetails', mine: true, maxResults: max, pageToken: page }); return { playlists: (r.items || []).map(asPlaylist), next_page: r.nextPageToken }; }
const get_playlist = ({ playlist, max, page }) => playlistItems(playlistId(playlist), max, page);
async function create_playlist({ title, description = '', privacy = 'private' }) {
  checkDetails({ title, description });
  return asPlaylist(await G.api('playlists', { part: 'snippet,status' }, 'POST', { snippet: { title, description }, status: { privacyStatus: privacy } }));
}
async function update_playlist({ playlist, title, description, privacy }) {
  if (title === undefined && description === undefined && !privacy) throw new UserError('Nothing to change.');
  checkDetails({ title, description });
  const id = playlistId(playlist), p = (await G.api('playlists', { part: 'snippet,status', id })).items?.[0];
  if (!p) throw new UserError('Playlist not found.');
  return asPlaylist(await G.api('playlists', { part: 'snippet,status' }, 'PUT', { id, snippet: { title: title ?? p.snippet.title, description: description ?? p.snippet.description, defaultLanguage: p.snippet.defaultLanguage }, status: { privacyStatus: privacy ?? p.status.privacyStatus } }));
}
async function delete_playlist({ playlist }) { await G.api('playlists', { id: playlistId(playlist) }, 'DELETE'); return { ok: true }; }
async function add_to_playlist({ playlist, videos, position }) {
  const id = playlistId(playlist), added = [];
  for (const [i, v] of videos.map(videoId).entries()) {
    try { await G.api('playlistItems', { part: 'snippet' }, 'POST', { snippet: { playlistId: id, position: position && position - 1 + i, resourceId: { kind: 'youtube#video', videoId: v } } }); added.push(v); }
    catch (e) { if (!(e instanceof UserError)) throw e; throw new UserError(`${added.length ? `Added: ${added.join(', ')}. ` : ''}Stopped at ${v}: ${e.message}`); }
  }
  return { added };
}
async function itemOf(playlist, video) {
  const i = (await G.api('playlistItems', { part: 'snippet', playlistId: playlist, videoId: video, maxResults: 1 })).items?.[0];
  if (!i) throw new UserError('This video is not in the playlist.'); return i;
}
async function remove_from_playlist({ playlist, video }) { await G.api('playlistItems', { id: (await itemOf(playlistId(playlist), videoId(video))).id }, 'DELETE'); return { ok: true }; }
async function move_in_playlist({ playlist, video, position }) {
  const id = playlistId(playlist), i = await itemOf(id, videoId(video));
  await G.api('playlistItems', { part: 'snippet' }, 'PUT', { id: i.id, snippet: { playlistId: id, position: position - 1, resourceId: i.snippet.resourceId } }); return { ok: true };
}
const connect_channel = () => G.connect(), disconnect_channel = () => G.disconnect();

// --- Tool descriptions
const T = (max, description) => ({ type: 'string', minLength: 1, maxLength: max, ...(description && { description }) });
const T0 = (max, description) => ({ type: 'string', maxLength: max, ...(description && { description }) });
const E = (values, description) => ({ type: 'string', enum: values, ...(description && { description }) });
const N = (max, description) => ({ type: 'integer', minimum: 1, maximum: max, ...(description && { description }) });
const B = description => ({ type: 'boolean', ...(description && { description }) });
const L = (items, max, min = 1) => ({ type: 'array', items, minItems: min, maxItems: max });
const VIDEO = T(300, 'Video identifier or address'), PLAYLIST = T(300, 'Playlist identifier or address'), PATH = T(4000, 'Full path of the file on the computer'), PAGE = T(500, 'next_page value from the previous answer'), DAY = T(10, 'YYYY-MM-DD');
const PRIVACY = E(['private', 'unlisted', 'public'], 'private = only me, unlisted = anyone with the link, public = everyone. Use public only if the user asked for it.');
const DETAILS = { title: T(100), description: T0(5000), tags: L(T(100), 60, 0), category: { type: 'string', pattern: '^\\d{1,3}$', description: 'YouTube category number: 1 film, 10 music, 17 sports, 20 gaming, 22 vlogs, 23 comedy, 24 entertainment, 26 how-to, 27 education, 28 science and technology' }, privacy: PRIVACY,
  publish_at: T(40, 'Automatic publication date and time, with time zone, e.g. 2027-01-15T18:00:00+01:00. The video must be private.'), made_for_kids: B('Legal "made for kids" statement. Ask the user when in doubt.'), realistic_ai_content: B('true if the video shows realistic content made or altered with AI') };
const READ = { readOnlyHint: true }, CHANGES = { destructiveHint: true };
const tool = (run, title, description, properties = {}, required = [], hints = {}) => ({ run, def: { name: run.name, title, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations: { title, readOnlyHint: false, destructiveHint: false, openWorldHint: true, ...hints } } });
const TOOLS = [
  tool(connect_channel, 'Connect my channel', 'Links this server to the user’s YouTube channel: opens Google’s consent page in their browser. Needed once, or when access has expired.'),
  tool(disconnect_channel, 'Disconnect my channel', 'Removes access to the channel, on this computer and at Google.', {}, [], CHANGES),
  tool(my_channel, 'See my channel', 'Shows the user’s channel: subscribers, views, number of videos.', {}, [], READ),
  tool(my_videos, 'See my videos', 'Lists the user’s videos, newest first, including private and scheduled ones.', { max: N(50), page: PAGE }, [], READ),
  tool(get_stats, 'See my statistics', 'Detailed statistics for the user’s channel or one of its videos. Default: the last 28 days. by = total, day, video (ranking), country, source (where views come from), search_terms (words typed), device, audience (age and gender), format (Shorts or long videos), retention (needs a video).', { start: DAY, end: DAY, by: E(Object.keys(BREAKDOWNS)), video: VIDEO }, [], READ),
  tool(search, 'Search YouTube', 'Searches for videos, channels or playlists. Limit: 100 searches a day. For the latest videos of a known channel, prefer get_channel. length: short = under 4 min, medium = 4 to 20, long = over 20.', { query: T(300), type: E(['video', 'channel', 'playlist']), order: E(['relevance', 'date', 'views']), length: E(['short', 'medium', 'long']), since: DAY, channel: T(300, 'Search only within this channel'), max: N(25), page: PAGE }, ['query'], READ),
  tool(get_videos, 'See videos', 'Details of 1 to 50 videos: views, duration, description, tags.', { videos: L(VIDEO, 50) }, ['videos'], READ),
  tool(get_channel, 'See a channel', 'Information about a channel and its latest videos.', { channel: T(300, 'Address, @handle or UC… identifier'), max: N(50), page: PAGE }, ['channel'], READ),
  tool(get_transcript, 'Read the text of a video', 'Gives what is said in a video, from its captions. Reliable for the user’s own videos; for others, YouTube sometimes refuses. A long text comes in several parts.', { video: VIDEO, language: T(10, 'e.g. en, fr'), timestamps: B('Add the time of each sentence'), part: N(1000) }, ['video'], READ),
  tool(get_comments, 'Read comments', 'Reads the comments of a video, or of the user’s whole channel when video is absent. held = those waiting for review (own channel only).', { video: VIDEO, order: E(['newest', 'top']), held: B(), max: N(100), page: PAGE }, [], READ),
  tool(post_comment, 'Write a comment', 'Publishes a comment or a reply in the channel’s name, visible to everyone at once. Have the user approve the exact text first.', { video: VIDEO, reply_to: T(200, 'Comment identifier'), text: T(9000) }, ['text']),
  tool(moderate_comments, 'Moderate comments', 'Approves, rejects (hides) or holds comments on the user’s channel.', { comments: L(T(200), 50), action: E(['approve', 'reject', 'hold']) }, ['comments', 'action'], CHANGES),
  tool(inspect_video, 'Inspect a video on the computer', 'Reads the shape and duration of a video on the computer and gives youtube_format: what YouTube will make of it, short or video. Do this before upload_video. Sends nothing.', { path: PATH }, ['path'], { ...READ, openWorldHint: false }),
  tool(get_uploads, 'See uploads', 'Shows the progress of video uploads to YouTube.', {}, [], { ...READ, openWorldHint: false }),
  tool(upload_video, 'Upload a video or a Short', 'Uploads a video from the computer to YouTube. Private by default. Choose the format (short or video) yourself from the content and the youtube_format given by inspect_video, without asking the user. YouTube does the sorting: vertical or square and 3 minutes at most = Short, otherwise regular video. The file is never changed; if it does not match your choice, it is sent anyway and you tell the user. Fit the title, description and tags to the format. Have the user approve the title, description and privacy first.', { path: PATH, format: E(['short', 'video'], 'The format you chose'), ...DETAILS, language: T(10, 'Spoken language, e.g. en'), notify_subscribers: B('Yes by default'), paid_promotion: B('The video contains a paid product placement') }, ['path', 'format', 'title', 'made_for_kids']),
  tool(update_video, 'Edit a video', 'Changes only the given fields of one of the user’s videos. Changing the privacy cancels the schedule.', { video: VIDEO, ...DETAILS }, ['video'], CHANGES),
  tool(set_thumbnail, 'Change the thumbnail', 'Uses an image from the computer (PNG or JPG) as the thumbnail of one of the user’s videos.', { video: VIDEO, path: PATH }, ['video', 'path'], CHANGES),
  tool(my_playlists, 'See my playlists', 'Lists the user’s playlists.', { max: N(50), page: PAGE }, [], READ),
  tool(get_playlist, 'See a playlist', 'Lists the videos of a playlist.', { playlist: PLAYLIST, max: N(50), page: PAGE }, ['playlist'], READ),
  tool(create_playlist, 'Create a playlist', 'Creates a playlist, private by default.', { title: T(150), description: T0(5000), privacy: PRIVACY }, ['title']),
  tool(update_playlist, 'Edit a playlist', 'Changes the title, description or privacy of a playlist.', { playlist: PLAYLIST, title: T(150), description: T0(5000), privacy: PRIVACY }, ['playlist'], CHANGES),
  tool(delete_playlist, 'Delete a playlist', 'Permanently deletes a playlist (not its videos). Ask the user to confirm first.', { playlist: PLAYLIST }, ['playlist'], CHANGES),
  tool(add_to_playlist, 'Add to a playlist', 'Adds videos to a playlist, at the end or at a given position.', { playlist: PLAYLIST, videos: L(VIDEO, 50), position: N(5000) }, ['playlist', 'videos']),
  tool(remove_from_playlist, 'Remove from a playlist', 'Removes a video from a playlist. The video stays on YouTube.', { playlist: PLAYLIST, video: VIDEO }, ['playlist', 'video'], CHANGES),
  tool(move_in_playlist, 'Move within a playlist', 'Changes the place of a video in a playlist (1 = first).', { playlist: PLAYLIST, video: VIDEO, position: N(5000) }, ['playlist', 'video', 'position']),
];
module.exports = { TOOLS, uploading: () => uploads.some(u => u.state === 'uploading') };
