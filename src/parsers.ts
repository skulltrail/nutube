export interface Video {
  id: string;
  title: string;
  channel: string;
  channelId: string;
  thumbnail: string;
  duration: string;
  publishedAt: string;
  genre?: string;
  setVideoId?: string;
  watched?: boolean;
  progressPercent?: number;
  unavailable?: boolean;
}

function readText(textRenderer: any): string {
  if (!textRenderer) return '';
  if (typeof textRenderer.simpleText === 'string') return textRenderer.simpleText;
  if (Array.isArray(textRenderer.runs)) {
    return textRenderer.runs
      .map((run: any) => run?.text || '')
      .join('')
      .trim();
  }
  return '';
}

function extractDurationAndProgressFromRenderer(renderer: any): { duration: string; progressPercent: number; watched: boolean } {
  const result = { duration: '', progressPercent: 0, watched: false };

  const directDuration = renderer.lengthText?.simpleText || renderer.lengthText?.runs?.[0]?.text;
  if (directDuration && /^\d+:\d+/.test(directDuration)) {
    result.duration = directDuration;
  }

  const overlays = renderer.thumbnailOverlays || [];
  for (const overlay of overlays) {
    const overlayDuration = overlay.thumbnailOverlayTimeStatusRenderer?.text?.simpleText ||
      overlay.thumbnailOverlayTimeStatusRenderer?.text?.runs?.[0]?.text;
    if (overlayDuration && /^\d+:\d+/.test(overlayDuration)) {
      result.duration = overlayDuration;
    }

    const resume = overlay.thumbnailOverlayResumePlaybackRenderer;
    if (resume) {
      const parsed = Number(resume.percentDurationWatched);
      if (Number.isFinite(parsed) && parsed > 0) {
        const clamped = Math.max(0, Math.min(100, Math.round(parsed)));
        result.progressPercent = Math.max(result.progressPercent, clamped);
      } else {
        // If YouTube omits the exact percent, assume fully watched.
        result.progressPercent = Math.max(result.progressPercent, 100);
      }
    }

    if (overlay.thumbnailOverlayWatchedStatusRenderer) {
      result.progressPercent = Math.max(result.progressPercent, 100);
    }
  }

  result.watched = result.progressPercent >= 90;
  return result;
}

const relativeAge = /\b(?:just now|(\d+)\s*(second|minute|hour|day|week|month|year)s?\s*ago)\b/i;

function playlistPublishTime(renderer: any): string {
  const published = readText(renderer.publishedTimeText);
  if (published) return published;
  // Playlist rows often put the upload age after the view count.
  const info = readText(renderer.videoInfo);
  return info.match(relativeAge)?.[0] || '';
}

export function parseVideoItem(item: any): Video | null {
  if (!item || typeof item !== 'object') return null;
  const renderer = item.playlistVideoRenderer || item.playlistPanelVideoRenderer;
  if (!renderer) return null;

  const videoId = renderer.videoId;
  const setVideoId = renderer.setVideoId;
  const isUnavailable = !videoId && !!setVideoId;
  if (!videoId && !setVideoId) return null;
  const { duration, progressPercent, watched } = extractDurationAndProgressFromRenderer(renderer);
  const title = readText(renderer.title) || (isUnavailable ? 'Unavailable video' : 'Unknown');
  const channel = readText(renderer.shortBylineText) || (isUnavailable ? 'Unavailable' : 'Unknown');
  const channelId = renderer.shortBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';
  const thumbnail = renderer.thumbnail?.thumbnails?.[0]?.url ||
    (videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : '');

  return {
    id: videoId || `unavailable:${setVideoId}`,
    title,
    channel,
    channelId,
    thumbnail,
    duration,
    publishedAt: playlistPublishTime(renderer),
    genre: [renderer.genre, renderer.category].find(value => typeof value === 'string' && value.trim()),
    setVideoId,
    watched,
    progressPercent,
    unavailable: isUnavailable,
  };
}

export function parseSubscriptionVideoItem(item: any): Video | null {
  if (!item || typeof item !== 'object') return null;
  const videoRenderer =
    item.videoRenderer ||
    item.content?.videoRenderer ||
    item.gridVideoRenderer ||
    item.compactVideoRenderer;

  if (!videoRenderer) return null;

  const videoId = videoRenderer.videoId;
  if (!videoId) return null;
  const { duration, progressPercent, watched } = extractDurationAndProgressFromRenderer(videoRenderer);

  return {
    id: videoId,
    title: videoRenderer.title?.runs?.[0]?.text || videoRenderer.title?.simpleText || 'Unknown',
    channel: videoRenderer.ownerText?.runs?.[0]?.text ||
             videoRenderer.shortBylineText?.runs?.[0]?.text ||
             videoRenderer.longBylineText?.runs?.[0]?.text || 'Unknown',
    channelId: videoRenderer.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
               videoRenderer.shortBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
               videoRenderer.longBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '',
    thumbnail: videoRenderer.thumbnail?.thumbnails?.[0]?.url || `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    duration,
    publishedAt: videoRenderer.publishedTimeText?.simpleText || videoRenderer.publishedTimeText?.runs?.[0]?.text || '',
    watched,
    progressPercent,
  };
}

export function extractDurationAndProgress(lockup: any): { duration: string; progressPercent: number; watched: boolean } {
  const result = { duration: '', progressPercent: 0, watched: false };

  const overlays = lockup.contentImage?.thumbnailViewModel?.overlays || [];

  for (const overlay of overlays) {
    const badges1 = overlay.thumbnailOverlayBadgeViewModel?.thumbnailBadges || [];
    for (const badge of badges1) {
      const text = badge.thumbnailBadgeViewModel?.text;
      if (text && /^\d+:\d+/.test(text)) {
        result.duration = text;
      }
    }

    const bottomOverlay = overlay.thumbnailBottomOverlayViewModel;
    if (bottomOverlay) {
      const progressBar = bottomOverlay.progressBar?.thumbnailOverlayProgressBarViewModel;
      if (progressBar?.valueRangeText) {
        const match = progressBar.valueRangeText.match(/(\d+)%/);
        if (match) {
          result.progressPercent = parseInt(match[1], 10);
          result.watched = result.progressPercent >= 90;
        }
      }

      const badges2 = bottomOverlay.badges || [];
      for (const badge of badges2) {
        const text = badge.thumbnailBadgeViewModel?.text;
        if (text && /^\d+:\d+/.test(text)) {
          result.duration = text;
        }
      }
    }

    if (overlay.thumbnailOverlayResumePlaybackRenderer) {
      result.watched = true;
      result.progressPercent = 100;
    }
  }

  return result;
}

export function parseLockupViewModel(lockup: any): Video | null {
  if (!lockup?.contentId) return null;

  const contentType = lockup.contentType;
  if (contentType && !contentType.includes('VIDEO')) return null;

  const videoId = lockup.contentId;
  const metadata = lockup.metadata?.lockupMetadataViewModel;
  const title = metadata?.title?.content || 'Unknown';

  // Some playlist rows put the channel on the avatar and start the text with views.
  const avatar = metadata?.image?.decoratedAvatarViewModel;
  const channelEndpoint = avatar?.rendererContext?.commandContext?.onTap?.innertubeCommand?.browseEndpoint;
  let channel = avatar?.a11yLabel?.match(/^Go to channel (.+)$/)?.[1] || channelEndpoint?.canonicalBaseUrl?.slice(1) || 'Unknown';
  let channelId = channelEndpoint?.browseId || '';
  let publishedAt = '';
  const metadataRows = metadata?.metadata?.contentMetadataViewModel?.metadataRows || [];
  for (const row of metadataRows) {
    const parts = row.metadataParts || [];
    for (const part of parts) {
      const text = part.text?.content || '';
      const browseEndpoint = part.text?.commandRuns?.[0]?.onTap?.innertubeCommand?.browseEndpoint;
      if (browseEndpoint?.browseId?.startsWith('UC')) {
        channel = text;
        channelId = browseEndpoint.browseId;
      } else if (channel === 'Unknown' && text) {
        channel = text;
      }
      if (text.toLowerCase().includes('ago')) {
        publishedAt = text;
      }
    }
  }

  const { duration, progressPercent, watched } = extractDurationAndProgress(lockup);

  return {
    id: videoId,
    title,
    channel,
    channelId,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    duration,
    publishedAt,
    watched,
    progressPercent,
  };
}

export function parseRelativeTime(text: string): number | undefined {
  const age = parseRelativeAgeMs(text);
  return age === undefined ? undefined : Date.now() - age;
}

export function parseRelativeAgeMs(text: string): number | undefined {
  if (!text) return undefined;

  const match = text.match(relativeAge);
  if (!match) return undefined;
  return match[1] ? Number(match[1]) * msPerUnit[match[2].toLowerCase()] : 0;
}

const msPerUnit: Record<string, number> = {
  second: 1000,
  minute: 60 * 1000,
  hour: 60 * 60 * 1000,
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
  year: 365 * 24 * 60 * 60 * 1000,
};
