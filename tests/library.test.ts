import { expect, it } from 'vitest';
import { compareSubscriptionVideosByPublishTime, fuzzyScore, scoreVideo, sortPlaylists, sortVideos, videoGenre, watchedProgress } from '../src/library';

it('matches accents, prefers contiguous words and rejects incomplete matches', () => {
  expect(fuzzyScore('cafe', 'Café')).toBeGreaterThan(fuzzyScore('cafe', 'c a f e'));
  expect(fuzzyScore('cab', 'café')).toBe(0);
  expect(fuzzyScore('', 'Café')).toBe(0);
});

it('honors manual progress overrides and clamps feed values', () => {
  expect(watchedProgress({ progressPercent: 93 }, { watched: false })).toBe(0);
  expect(watchedProgress({}, { watched: true })).toBe(100);
  expect(watchedProgress({ progressPercent: 104 })).toBe(100);
  expect(watchedProgress({ watched: true })).toBe(100);
  expect(watchedProgress({})).toBe(0);
});

it('ranks partially watched videos until the configured threshold', () => {
  const video = { duration: '12:00', publishedAt: 'just now' };
  expect(scoreVideo(video, 69, 70)).toBeCloseTo(1.6);
  expect(scoreVideo(video, 70, 70)).toBeCloseTo(-0.9);
  expect(scoreVideo({ duration: '1:00:00', publishedAt: '5 days ago' }, 0, 70)).toBeCloseTo(0.275);
  expect(scoreVideo({ duration: 'LIVE', publishedAt: '' }, 0, 70)).toBe(0);
});

it('keeps unknown dates stable after dated subscriptions', () => {
  const dates = ['LIVE', '2 days ago', 'just now', '', '1 hour ago'];
  const sorted = dates.map(publishedAt => ({ publishedAt })).sort(compareSubscriptionVideosByPublishTime);
  expect(sorted.map(v => v.publishedAt)).toEqual(['just now', '1 hour ago', '2 days ago', 'LIVE', '']);
});

const queue = [
  { id: 'a', title: 'Lesson 10', channel: 'Zoo', duration: '1:02:00', publishedAt: '2 days ago' },
  { id: 'b', title: 'Unknown', channel: 'Unknown', duration: 'LIVE', publishedAt: '' },
  { id: 'c', title: 'Lesson 2', channel: 'Álpha', duration: '9:59', publishedAt: 'Streamed 2 hours ago' },
  { id: 'd', title: 'Chess', channel: 'alpha', duration: '10:00', publishedAt: '2 days ago' },
  { id: 'e', title: 'Deleted', channel: 'Unavailable', duration: '', publishedAt: '', unavailable: true },
];

it.each([
  ['custom', 'abcde'], ['channel', 'cdabe'], ['channel-desc', 'acdbe'],
  ['title', 'dcabe'], ['title-desc', 'acdbe'], ['genre', 'acdbe'],
  ['oldest', 'adcbe'], ['newest', 'cadbe'], ['shortest', 'cdabe'], ['longest', 'adcbe'],
])('sorts by %s without mutating the queue or reversing ties', (mode, expected) => {
  expect(sortVideos(queue, mode).map(v => v.id).join('')).toBe(expected);
  expect(queue.map(v => v.id).join('')).toBe('abcde');
});

it('mixes calendar dates with relative ages and puts invalid durations last', () => {
  const older = { ...queue[0], publishedAt: '2005-01-01', duration: '2:90' };
  for (const mode of ['newest', 'longest', 'shortest']) {
    expect(sortVideos([older, queue[2]], mode)).toEqual([queue[2], older]);
  }
});

it('prefers genre overrides to metadata and labels local guesses', () => {
  const video = { title: 'Chess', channel: 'Science TV', genre: 'Games' };
  expect(videoGenre(video, ['note', 'genre: Strategy'])).toEqual({ name: 'Strategy', inferred: false });
  expect(videoGenre(video)).toEqual({ name: 'Games', inferred: false });
  expect(videoGenre({ ...video, genre: '' })).toEqual({ name: 'Sports', inferred: true });
  expect(videoGenre({ title: 'New episode', channel: 'Science TV' })?.name).toBe('Science & technology');
  expect(videoGenre(queue[1])).toBeUndefined();
});

it.each([
  ['alpha', 'ab'], ['alpha-reverse', 'ba'], ['count-desc', 'ab'], ['count-asc', 'ba'], ['default', 'ba'],
])('sorts playlists by %s without changing the source', (mode, expected) => {
  const playlists = [{ title: 'b', videoCount: 0 }, { title: 'a', videoCount: 12 }];
  expect(sortPlaylists(playlists, mode).map(p => p.title).join('')).toBe(expected);
  expect(playlists[0].title).toBe('b');
});
