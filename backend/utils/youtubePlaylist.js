const axios = require('axios');

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+417;'
};

/**
 * Extracts a YouTube playlist ID from a playlist URL, watch URL with ?list=, or raw ID.
 * @param {string} input
 * @returns {string|null}
 */
function extractPlaylistId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();

  // Direct playlist ID (e.g. PL..., UU..., OLAK5uy_..., FL...)
  if (/^[A-Za-z0-9_-]{10,}$/.test(trimmed) && !trimmed.includes('http')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const listParam = parsed.searchParams.get('list');
    if (listParam && /^[A-Za-z0-9_-]+$/.test(listParam)) {
      return listParam;
    }
  } catch {
    // Fallback to regex for partial/malformed URLs
  }

  const match = trimmed.match(/[?&]list=([A-Za-z0-9_-]+)/i);
  return match ? match[1] : null;
}

/**
 * Extracts a balanced JSON object starting after a marker (e.g. ytInitialData = ).
 * @param {string} html
 * @returns {object|null}
 */
function parseYtInitialData(html) {
  if (!html || typeof html !== 'string') return null;

  const markers = [
    'var ytInitialData = ',
    'window["ytInitialData"] = ',
    "window['ytInitialData'] = ",
    'ytInitialData = '
  ];

  for (const marker of markers) {
    const markerIdx = html.indexOf(marker);
    if (markerIdx === -1) continue;

    const jsonStart = html.indexOf('{', markerIdx + marker.length);
    if (jsonStart === -1) continue;

    let depth = 0;
    let inString = false;
    let escapeNext = false;

    for (let i = jsonStart; i < html.length; i++) {
      const ch = html[i];

      if (escapeNext) {
        escapeNext = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escapeNext = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;

      if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          const jsonStr = html.slice(jsonStart, i + 1);
          try {
            return JSON.parse(jsonStr);
          } catch {
            break;
          }
        }
      }
    }
  }

  return null;
}

/**
 * Extracts Innertube API key and client version from YouTube HTML.
 * @param {string} html
 * @returns {{ apiKey: string|null, clientVersion: string }}
 */
function extractInnertubeConfig(html) {
  const apiKeyMatch = html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
  const versionMatch = html.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/);
  return {
    apiKey: apiKeyMatch ? apiKeyMatch[1] : null,
    clientVersion: versionMatch ? versionMatch[1] : '2.20240415.01.00'
  };
}

/**
 * Parses a YouTube duration string (e.g. "1:05:30" or "12:34") into seconds.
 * @param {string} text
 * @returns {number}
 */
function parseDurationTextToSeconds(text) {
  if (!text || typeof text !== 'string') return 0;
  const parts = text.trim().split(':').map(p => parseInt(p, 10));
  if (parts.some(isNaN)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

/**
 * Formats seconds into mm:ss or hh:mm:ss.
 * @param {number} totalSeconds
 * @returns {string}
 */
function formatSeconds(totalSeconds) {
  if (!totalSeconds || totalSeconds <= 0) return '';
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

/**
 * Recursively collects all values for a given object key in a nested structure.
 * @param {any} node
 * @param {string} targetKey
 * @param {Array} results
 * @returns {Array}
 */
function collectByKey(node, targetKey, results = []) {
  if (!node || typeof node !== 'object') return results;

  if (Array.isArray(node)) {
    for (const item of node) {
      collectByKey(item, targetKey, results);
    }
    return results;
  }

  if (Object.prototype.hasOwnProperty.call(node, targetKey)) {
    results.push(node[targetKey]);
  }

  for (const key of Object.keys(node)) {
    if (key !== targetKey) {
      collectByKey(node[key], targetKey, results);
    }
  }

  return results;
}

/**
 * Extracts text from a YouTube runs/simpleText field.
 * @param {object} textObj
 * @returns {string}
 */
function readYtText(textObj) {
  if (!textObj) return '';
  if (typeof textObj === 'string') return textObj;
  if (textObj.simpleText) return textObj.simpleText;
  if (Array.isArray(textObj.runs)) {
    return textObj.runs.map((r) => r.text || '').join('');
  }
  return '';
}

/**
 * Extracts playlist metadata and video items from ytInitialData or continuation JSON.
 * @param {object} data
 * @param {string} playlistId
 * @returns {{ playlistTitle: string, videos: Array, continuationToken: string|null }}
 */
function extractVideosFromYtData(data, playlistId) {
  const playlistTitle =
    data?.metadata?.playlistMetadataRenderer?.title ||
    readYtText(data?.header?.playlistHeaderRenderer?.title) ||
    data?.microformat?.microformatDataRenderer?.title ||
    'YouTube Playlist';

  const renderers = collectByKey(data, 'playlistVideoRenderer');
  const videos = [];

  for (const r of renderers) {
    if (!r || !r.videoId) continue;

    const title = readYtText(r.title).trim();
    if (!title || title === '[Deleted video]' || title === '[Private video]') {
      continue;
    }
    if (r.isPlayable === false) {
      continue;
    }

    const parsedIndex = parseInt(readYtText(r.index), 10);
    const lengthSeconds =
      parseInt(r.lengthSeconds, 10) ||
      parseDurationTextToSeconds(readYtText(r.lengthText));
    const durationText = readYtText(r.lengthText) || formatSeconds(lengthSeconds);
    const durationMinutes =
      lengthSeconds > 0 ? Math.max(1, Math.round(lengthSeconds / 60)) : null;

    const thumbnails = r.thumbnail?.thumbnails || [];
    const bestThumb =
      thumbnails.length > 0
        ? thumbnails[thumbnails.length - 1].url.split('?')[0]
        : `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg`;

    videos.push({
      videoId: r.videoId,
      title,
      index: Number.isFinite(parsedIndex) ? parsedIndex : videos.length + 1,
      lengthSeconds: lengthSeconds || 0,
      durationText: durationText || 'N/A',
      durationMinutes,
      thumbnailUrl: bestThumb,
      channelTitle: readYtText(r.shortBylineText).trim(),
      url: `https://www.youtube.com/watch?v=${r.videoId}&list=${playlistId}`
    });
  }

  const continuations = collectByKey(data, 'continuationItemRenderer');
  let continuationToken = null;
  for (const c of continuations) {
    const token =
      c?.continuationEndpoint?.continuationCommand?.token ||
      c?.button?.buttonRenderer?.command?.continuationCommand?.token;
    if (token) {
      continuationToken = token;
      break;
    }
  }

  return { playlistTitle, videos, continuationToken };
}

/**
 * Decodes basic XML entities in RSS feeds.
 * @param {string} str
 * @returns {string}
 */
function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Fallback parser using YouTube's public playlist Atom/RSS feed (up to 15 latest videos).
 * @param {string} xml
 * @param {string} playlistId
 * @returns {{ playlistTitle: string, videos: Array }}
 */
function parseRssFeed(xml, playlistId) {
  const feedTitleMatch = xml.match(/<feed[\s\S]*?<title>([\s\S]*?)<\/title>/i);
  const playlistTitle = feedTitleMatch
    ? decodeXmlEntities(feedTitleMatch[1].trim())
    : 'YouTube Playlist';

  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
  const videos = [];

  entries.forEach((entry, idx) => {
    const videoIdMatch = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i);
    const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/i);
    const thumbMatch = entry.match(/<media:thumbnail[^>]*url="([^"]+)"/i);
    const authorMatch = entry.match(/<author>\s*<name>([\s\S]*?)<\/name>/i);

    if (videoIdMatch && titleMatch) {
      const videoId = videoIdMatch[1].trim();
      videos.push({
        videoId,
        title: decodeXmlEntities(titleMatch[1].trim()),
        index: idx + 1,
        lengthSeconds: 0,
        durationText: 'N/A',
        durationMinutes: null,
        thumbnailUrl:
          thumbMatch?.[1] || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        channelTitle: authorMatch ? decodeXmlEntities(authorMatch[1].trim()) : '',
        url: `https://www.youtube.com/watch?v=${videoId}&list=${playlistId}`
      });
    }
  });

  return { playlistTitle, videos };
}

/**
 * Fetches all videos from a public/unlisted YouTube playlist without an API key.
 * @param {string} playlistUrlOrId
 * @param {object} [options]
 * @param {number} [options.maxVideos=200]
 * @returns {Promise<{ playlistId: string, playlistTitle: string, totalCount: number, videos: Array }>}
 */
async function fetchYoutubePlaylist(playlistUrlOrId, { maxVideos = 200 } = {}) {
  const playlistId = extractPlaylistId(playlistUrlOrId);
  if (!playlistId) {
    const err = new Error(
      'Invalid YouTube playlist URL. Please provide a URL containing ?list=... or a valid playlist ID.'
    );
    err.statusCode = 400;
    throw err;
  }

  if (playlistId === 'WL' || playlistId === 'LL') {
    const err = new Error(
      'Watch Later (WL) and Liked Videos (LL) are private playlists and cannot be imported.'
    );
    err.statusCode = 400;
    throw err;
  }

  if (playlistId.startsWith('RD')) {
    const err = new Error(
      'YouTube Mix playlists (list=RD...) are auto-generated per user and cannot be imported. Please use a standard or course playlist.'
    );
    err.statusCode = 400;
    throw err;
  }

  const playlistPageUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}&hl=en`;
  let html = '';

  try {
    const response = await axios.get(playlistPageUrl, {
      headers: DEFAULT_HEADERS,
      timeout: 15000
    });
    html = response.data;
  } catch (networkErr) {
    const err = new Error(
      `Failed to reach YouTube to fetch playlist (${networkErr.message}).`
    );
    err.statusCode = 502;
    throw err;
  }

  const ytData = parseYtInitialData(html);
  const seen = new Set();
  const collectedVideos = [];
  let playlistTitle = 'YouTube Playlist';

  const appendUnique = (items) => {
    for (const item of items) {
      if (!seen.has(item.videoId)) {
        seen.add(item.videoId);
        const orderIndex = collectedVideos.length + 1;
        collectedVideos.push({
          ...item,
          index: orderIndex,
          url: `https://www.youtube.com/watch?v=${item.videoId}&list=${playlistId}&index=${orderIndex}`
        });
      }
      if (collectedVideos.length >= maxVideos) break;
    }
  };

  if (ytData) {
    const firstPage = extractVideosFromYtData(ytData, playlistId);
    playlistTitle = firstPage.playlistTitle || playlistTitle;
    appendUnique(firstPage.videos);

    // Fetch additional pages if playlist has > 100 videos
    let nextToken = firstPage.continuationToken;
    const { apiKey, clientVersion } = extractInnertubeConfig(html);
    let pageCount = 0;

    while (nextToken && apiKey && collectedVideos.length < maxVideos && pageCount < 3) {
      pageCount++;
      try {
        const browseRes = await axios.post(
          `https://www.youtube.com/youtubei/v1/browse?key=${apiKey}`,
          {
            context: {
              client: {
                clientName: 'WEB',
                clientVersion
              }
            },
            continuation: nextToken
          },
          {
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': DEFAULT_HEADERS['User-Agent'],
              'Accept-Language': DEFAULT_HEADERS['Accept-Language']
            },
            timeout: 12000
          }
        );

        const nextPage = extractVideosFromYtData(browseRes.data, playlistId);
        appendUnique(nextPage.videos);
        nextToken = nextPage.continuationToken;
      } catch (contErr) {
        console.warn('Playlist continuation fetch stopped early:', contErr.message);
        break;
      }
    }
  }

  // Fallback to YouTube RSS feed if HTML parsing yielded no videos
  if (collectedVideos.length === 0) {
    try {
      const rssRes = await axios.get(
        `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`,
        { headers: DEFAULT_HEADERS, timeout: 10000 }
      );
      const rssParsed = parseRssFeed(rssRes.data, playlistId);
      if (rssParsed.playlistTitle) {
        playlistTitle = rssParsed.playlistTitle;
      }
      appendUnique(rssParsed.videos);
    } catch {
      // Ignore RSS fallback errors and surface clean not-found message below
    }
  }

  if (collectedVideos.length === 0) {
    const err = new Error(
      'No playable videos found in this playlist. Make sure the playlist is Public or Unlisted and contains videos.'
    );
    err.statusCode = 404;
    throw err;
  }

  return {
    playlistId,
    playlistTitle,
    totalCount: collectedVideos.length,
    videos: collectedVideos
  };
}

module.exports = {
  extractPlaylistId,
  parseYtInitialData,
  extractVideosFromYtData,
  parseRssFeed,
  parseDurationTextToSeconds,
  fetchYoutubePlaylist
};
