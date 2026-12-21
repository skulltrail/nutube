import { parseRelativeAgeMs, type Video } from './parsers';

function normalizeText(text: string): string {
  return String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

export function fuzzyScore(query: string, text: string): number {
  const q = normalizeText(query);
  const t = normalizeText(text);
  if (!q || !t) return 0;
  if (t.includes(q)) return 0.85 + Math.min(0.14, q.length / Math.max(20, t.length));

  let qi = 0;
  let contiguous = 0;
  let longest = 0;
  let firstMatch = -1;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      if (firstMatch === -1) firstMatch = i;
      longest = Math.max(longest, ++contiguous);
      qi++;
    } else {
      contiguous = 0;
    }
  }
  if (qi < q.length) return 0;
  return (q.length / t.length) * 0.35 + (longest / q.length) * 0.35 + (1 - firstMatch / t.length) * 0.3;
}

export function watchedProgress(
  video: Pick<Video, 'progressPercent' | 'watched'>, override?: { watched: boolean }
): number {
  if (override) return override.watched ? 100 : 0;
  const progress = Number(video.progressPercent);
  if (Number.isFinite(progress) && progress > 0) return Math.min(100, progress);
  return video.watched ? 100 : 0;
}

function parseDurationSeconds(duration: string): number | null {
  if (!/^\d+(?::[0-5]\d){1,2}$/.test(duration)) return null;
  const parts = duration.split(':').map(Number);
  return parts.reduce((total, part) => total * 60 + part, 0);
}

const genres: [string, RegExp][] = [
  ['Gaming', /\b(gaming|gamers?|video games?|gameplay|nintendo|xbox|playstation|minecraft|gta|esports)\b/i],
  ['Sports', /\b(sports?|football(?:er)?s?|f[uú]tbol|soccer|basketball|baseball|nba|nfl|premier league|la liga|f1|formula 1|chess)\b/i],
  ['Film & TV', /\b(films?|movies?|cinema|hollywood|marvel|avengers|netflix|tv shows?|season \d+|finale|trailer)\b/i],
  ['Science & technology', /\b(science|tech|technology|engineering|programming|software|linux|docker|kubernetes|devops|homelab|servers?|smart home|ai|gpus?|gadgets?|computers?|iphones?|android|smartphones?|internet|encryption|physics|math)\b/i],
  ['Music', /\b(official audio|lyrics?|songs?|albums?|concert|guitar|piano|music)\b/i],
  ['Business & finance', /\b(business|finance|money|economy|economics|investing|tax|banking|income|paychecks?|wealth)\b/i],
  ['News & politics', /\b(news|politics|congress|president|elections?|government|parliament|democrats?|republicans?)\b/i],
  ['History', /\b(history|ancient|historical|medieval|archaeology|world war)\b/i],
  ['Food & travel', /\b(cooking|recipes?|food|kitchen|travel|tourism|vacation)\b/i],
  ['Health & fitness', /\b(health|fitness|workout|gym|medicine|nutrition|weight loss)\b/i],
  ['Comedy', /\b(comedy|funniest|stand-up|pranks?|sketch comedy)\b/i],
  ['Education', /\b(education|tutorial|course|lesson|explained|how to)\b/i],
];

export function videoGenre(video: Pick<Video, 'title' | 'channel' | 'genre'>, tags: string[] = []) {
  const override = tags.find(tag => /^genre:\s*\S/i.test(tag))?.slice(6).trim();
  const name = override || video.genre?.trim();
  if (name) return { name, inferred: false };
  for (const text of [video.title, video.channel.replace(/([a-z])([A-Z])/g, '$1 $2')]) {
    const match = genres.find(([, pattern]) => pattern.test(text));
    if (match) return { name: match[0], inferred: true };
  }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
type SortableVideo = Pick<Video, 'title' | 'channel' | 'duration' | 'publishedAt' | 'genre' | 'unavailable'>;

// Compute keys once. Equal and missing values retain their saved positions relative to each other.
export function sortVideos<T extends SortableVideo>(
  videos: T[], mode: string, genre = (video: T) => videoGenre(video)?.name
): T[] {
  const now = Date.now();
  function key(video: T) {
    if (video.unavailable) return;
    switch (mode) {
      case 'channel':
      case 'channel-desc':
        return video.channel === 'Unknown' ? undefined : video.channel.trim() || undefined;
      case 'title':
      case 'title-desc':
        return video.title === 'Unknown' ? undefined : video.title.trim() || undefined;
      case 'genre':
        return genre(video);
      case 'shortest':
      case 'longest':
        return parseDurationSeconds(video.duration);
      case 'newest':
      case 'oldest': {
        const age = parseRelativeAgeMs(video.publishedAt);
        if (age !== undefined) return now - age;
        const date = Date.parse(video.publishedAt);
        return Number.isFinite(date) ? date : undefined;
      }
    }
  }
  const direction = ['channel-desc', 'title-desc', 'longest', 'newest'].includes(mode) ? -1 : 1;
  return videos.map(video => ({ video, value: key(video) })).sort(({ value: a }, { value: b }) => {
    if (a == null) return b == null ? 0 : 1;
    if (b == null) return -1;
    return direction * (typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b)));
  }).map(item => item.video);
}

export function scoreVideo(
  video: Pick<Video, 'duration' | 'publishedAt'>, progress: number, threshold: number
): number {
  const progressScore = progress >= threshold ? -1.8 : progress > 0 ? 0.7 : 0;
  const seconds = parseDurationSeconds(video.duration);
  const preferred = 12 * 60;
  const durationScore = seconds === null ? 0 : 1 - Math.min(1, Math.abs(seconds - preferred) / preferred);
  const age = parseRelativeAgeMs(video.publishedAt);
  const recencyScore = age === undefined ? 0 : 1 / (1 + age / (5 * 86_400_000));
  return durationScore * 0.35 + recencyScore * 0.55 + progressScore;
}

export function compareSubscriptionVideosByPublishTime(
  a: Pick<Video, 'publishedAt'>, b: Pick<Video, 'publishedAt'>
): number {
  const first = parseRelativeAgeMs(a.publishedAt);
  const second = parseRelativeAgeMs(b.publishedAt);
  if (first === undefined) return second === undefined ? 0 : 1;
  return second === undefined ? -1 : first - second;
}

export function sortPlaylists<T extends { title: string; videoCount?: number }>(items: T[], mode: string): T[] {
  const sorted = [...items];
  if (mode === 'alpha' || mode === 'alpha-reverse') {
    const direction = mode === 'alpha' ? 1 : -1;
    sorted.sort((a, b) => direction * a.title.toLowerCase().localeCompare(b.title.toLowerCase()));
  } else if (mode === 'count-desc' || mode === 'count-asc') {
    const direction = mode === 'count-asc' ? 1 : -1;
    sorted.sort((a, b) => direction * ((a.videoCount || 0) - (b.videoCount || 0)));
  }
  return sorted;
}
