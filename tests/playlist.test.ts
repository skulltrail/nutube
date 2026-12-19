import { it, expect, vi } from 'vitest';
import { playlistAccess, readPlaylist } from '../src/playlist';

const row = (n: number) => ({ playlistVideoRenderer: { videoId: 'v' + n, setVideoId: String(n) } });
const token = { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'next' } } } };
const first = Array.from({ length: 100 }, (_, i) => row(i));
const later = Array.from({ length: 64 }, (_, i) => row(i + 100));
const page = (contents: unknown[], total?: number) => ({
  header: total === undefined ? {} : { playlistHeaderRenderer: { numVideosText: { simpleText: String(total) } } },
  contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: {
    sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [
      { messageRenderer: {} }, { playlistVideoListRenderer: { contents } },
    ] } }] },
  } } }] } },
});

it.each([
  { onResponseReceivedEndpoints: [{ appendContinuationItemsAction: { continuationItems: later } }] },
  { onResponseReceivedActions: [{ unrelated: {} }, { appendContinuationItemsAction: { continuationItems: later } }] },
  { onResponseReceivedCommands: [{ reloadContinuationItemsCommand: { continuationItems: later } }] },
  { continuationContents: { playlistVideoListContinuation: { contents: later } } },
])('loads the second page of a 164-video playlist %#', async second => {
  const browse = vi.fn().mockResolvedValueOnce(page([...first, token], 164)).mockResolvedValueOnce(second);
  const videos = await readPlaylist('VLWL', browse, true);
  expect(videos).toHaveLength(164);
  expect(videos[163].id).toBe('v163');
  expect(browse.mock.calls).toEqual([[{ browseId: 'VLWL' }], [{ continuation: 'next' }]]);
});

it('keeps unavailable entries and respects an exact 100-row total', async () => {
  const data = page([{ playlistVideoRenderer: { setVideoId: 'unavailable' } }, ...first.slice(1)], 100);
  const videos = await readPlaylist('VLWL', async () => data, true);
  expect(videos[0].unavailable).toBe(true);
  expect(videos).toHaveLength(100);
});

it('stops on loops and unknown continuation data', async () => {
  const browse = vi.fn().mockResolvedValueOnce(page([row(1), token]))
    .mockResolvedValue({ continuationContents: { playlistVideoListContinuation: { contents: [row(2), token] } } });
  await expect(readPlaylist('VLWL', browse)).rejects.toThrow(/stalled/);
  expect(browse).toHaveBeenCalledTimes(2);
  await expect(readPlaylist('VLWL', async () => page([token]))).rejects.toThrow(/unreadable/);
});

it('blocks truncated queues, missing tokens and unknown entries', async () => {
  for (const data of [page(first), page(first, 164), page([{}]), page([{ continuationItemRenderer: {} }]), {}]) {
    await expect(readPlaylist('VLWL', async () => data, true)).rejects.toThrow();
  }
});

const lockup = (id: string, playlistId = 'PLtest') => ({ lockupViewModel: {
  contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', contentId: id,
  metadata: { lockupMetadataViewModel: { title: { content: 'Episode ' + id } } },
  rendererContext: { commandContext: { onTap: { innertubeCommand: { watchEndpoint: { playlistId } } } } },
} });
const more = { continuationItemViewModel: { continuationCommand: {
  innertubeCommand: { continuationCommand: { token: 'page2' } },
} } };
const savedPage = (contents: unknown[], targetId?: string) => ({
  contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: {
    sectionListRenderer: { contents: [
      { itemSectionRenderer: { contents: [lockup('other', 'PLother')], targetId: 'PLother' } },
      { itemSectionRenderer: { contents, targetId } },
      more, // A separate continuation below the playlist loads recommendations.
    ] },
  } } }] } },
});

it('reads saved playlist rows in order without following recommendations', async () => {
  const browse = vi.fn().mockResolvedValue(savedPage([lockup('a'), lockup('b'), lockup('a')], 'PLtest'));
  const videos = await readPlaylist('VLPLtest', browse);
  expect(videos.map(video => video.title)).toEqual(['Episode a', 'Episode b', 'Episode a']);
  expect(browse).toHaveBeenCalledOnce();
});

it('follows only the saved playlist continuation, including when the first section has no target', async () => {
  const browse = vi.fn().mockResolvedValueOnce(savedPage([lockup('a'), more])).mockResolvedValueOnce({
    onResponseReceivedActions: [
      { appendContinuationItemsAction: { targetId: 'PLother', continuationItems: [lockup('x', 'PLother')] } },
      { appendContinuationItemsAction: { targetId: 'PLtest', continuationItems: [lockup('b')] } },
    ],
  });
  expect((await readPlaylist('VLPLtest', browse)).map(video => video.id)).toEqual(['a', 'b']);
  expect(browse).toHaveBeenLastCalledWith({ continuation: 'page2' });
});

it('does not import unrelated lockups or use read-only rows for queue verification', async () => {
  await expect(readPlaylist('VLPLtest', async () => savedPage([lockup('x', 'PLother')]))).rejects.toThrow();
  await expect(readPlaylist('VLWL', async () => savedPage([lockup('x', 'WL')], 'WL'), true)).rejects.toThrow();
});

it('recognizes library controls for the requested playlist regardless of UI language', () => {
  const menu = [{ likeEndpoint: { target: { playlistId: 'theirs' } } },
    { deletePlaylistEndpoint: { playlistId: 'mine' } }];
  expect(playlistAccess({ menu }, 'theirs')).toBe('saved');
  expect(playlistAccess({ menu }, 'mine')).toBe('owned');
  expect(playlistAccess({ menu }, 'unknown')).toBeUndefined();
  expect(playlistAccess({ header: { toggleButtonViewModel: {
    toggledButtonViewModel: { buttonViewModel: { iconName: 'PLAYLIST_ADD_CHECK' } },
  } } }, 'theirs')).toBe('saved');
});

it('handles older playlist headers and list permissions without assuming ownership', () => {
  expect(playlistAccess({ header: { playlistHeaderRenderer: { isEditable: false } } }, 'id')).toBe('saved');
  expect(playlistAccess({ isOwned: false, isEditable: true }, 'id')).toBe('saved');
  const editable = { playlistVideoListRenderer: { isEditable: true } };
  expect(playlistAccess({ contents: { singleColumnBrowseResultsRenderer: {
    tabs: [{ tabRenderer: { content: editable } }],
  } } }, 'id')).toBe('owned');
  expect(playlistAccess({}, 'id')).toBeUndefined();
});
