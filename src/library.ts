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
  if (!duration || typeof duration !== 'string' || !duration.includes(':')) return null;
  const parts = duration.split(':').map(Number);
  if (parts.some(Number.isNaN) || parts.length > 3) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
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
