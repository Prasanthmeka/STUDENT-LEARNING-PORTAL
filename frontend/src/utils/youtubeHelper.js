const DEFAULT_FALLBACK_THUMBNAIL =
  'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?q=80&w=640';

/**
 * Extracts an 11-character YouTube video ID from standard, short, embed, or shorts URLs.
 */
export function getYoutubeId(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  const match = trimmed.match(
    /(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?|shorts)\/|.*[?&]v=)|youtu\.be\/)([^"&?/\s]{11})/i
  );
  return match ? match[1] : null;
}

/**
 * Extracts the `list` query parameter from a YouTube playlist or watch URL.
 */
export function getYoutubePlaylistId(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();

  try {
    const parsed = new URL(trimmed);
    const listId = parsed.searchParams.get('list');
    if (listId) return listId;
  } catch {
    // Fallback to regex
  }

  const match = trimmed.match(/[?&]list=([A-Za-z0-9_-]+)/i);
  return match ? match[1] : null;
}

/**
 * Extracts the 1-based `index` query parameter from a YouTube playlist item URL.
 */
export function getYoutubePlaylistIndex(url) {
  if (!url || typeof url !== 'string') return null;
  const match = url.match(/[?&]index=(\d+)/i);
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Parses playlist metadata encoded on a video record (`youtube_url` + `[Playlist: ...]` in description).
 */
export function getPlaylistMetaFromVideo(video) {
  if (!video) {
    return {
      playlistId: null,
      playlistIndex: null,
      playlistTitle: null,
      cleanDescription: ''
    };
  }

  const url = video.youtube_url || video.url || '';
  const playlistId = video.playlist_group_id || getYoutubePlaylistId(url);
  const playlistIndex = video.playlist_index ?? getYoutubePlaylistIndex(url);

  const rawDesc = video.description || '';
  const tagMatch = rawDesc.match(/^\[Playlist:\s*(.+?)\](?:\r?\n)?/i);
  const playlistTitle = tagMatch ? tagMatch[1].trim() : null;
  const cleanDescription = tagMatch ? rawDesc.slice(tagMatch[0].length).trim() : rawDesc;

  return {
    playlistId,
    playlistIndex,
    playlistTitle,
    cleanDescription
  };
}

/**
 * Returns the best thumbnail URL for a video record.
 */
export function getYoutubeThumbnail(video) {
  if (video?.thumbnail_url) return video.thumbnail_url;
  const ytId = getYoutubeId(video?.youtube_url || video?.url);
  return ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : DEFAULT_FALLBACK_THUMBNAIL;
}
