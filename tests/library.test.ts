import { expect, it } from 'vitest';
import { compareSubscriptionVideosByPublishTime, fuzzyScore, scoreVideo, sortPlaylists, watchedProgress } from '../src/library';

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

it.each([
  ['alpha', 'ab'], ['alpha-reverse', 'ba'], ['count-desc', 'ab'], ['count-asc', 'ba'], ['default', 'ba'],
])('sorts playlists by %s without changing the source', (mode, expected) => {
  const playlists = [{ title: 'b', videoCount: 0 }, { title: 'a', videoCount: 12 }];
  expect(sortPlaylists(playlists, mode).map(p => p.title).join('')).toBe(expected);
  expect(playlists[0].title).toBe('b');
});
