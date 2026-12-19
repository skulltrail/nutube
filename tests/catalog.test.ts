import { expect, it, vi } from 'vitest';
import { readCatalog } from '../src/catalog';

function card(id: string, title = id) {
  return { richItemRenderer: { content: { lockupViewModel: {
    contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
    metadata: { lockupMetadataViewModel: { title: { content: title } } },
  } } } };
}

function feed(contents: unknown[]) {
  return { contents: { twoColumnBrowseResultsRenderer: { tabs: [
    { tabRenderer: { selected: false, content: { richGridRenderer: { contents: [card('unrelated')] } } } },
    { tabRenderer: { selected: true, content: { richGridRenderer: { contents } } } },
  ] } } };
}

const next = { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'next' } } } };

it('matches the full 15-playlist feed, including both built-ins and the saved lists beyond the preview', async () => {
  const owned = Array.from({ length: 11 }, (_, i) => card('PL' + i));
  const browse = vi.fn().mockResolvedValueOnce(feed([
    ...owned, card('WL', 'Watch Later'), card('LL', 'Liked videos'), next,
  ])).mockResolvedValueOnce({ onResponseReceivedActions: [{ appendContinuationItemsAction: {
    continuationItems: [card('PL10'), card('PL11', 'Saved'), card('PL12', 'Saved')],
  } }] });
  const lists = await readCatalog(browse);
  expect(lists).toHaveLength(15);
  expect(lists.slice(-4).map(p => p.id)).toEqual(['WL', 'LL', 'PL11', 'PL12']);
  expect(lists.slice(11, 13).map(p => p.access)).toEqual(['system', 'system']);
  expect(browse.mock.calls).toEqual([[{ browseId: 'FEplaylist_aggregation' }], [{ continuation: 'next' }]]);
});

it('handles legacy grids, view model continuations and built-in IDs even with edit controls', async () => {
  const browse = vi.fn().mockResolvedValueOnce({ contents: { sectionListRenderer: { contents: [
    { itemSectionRenderer: { contents: [{ gridRenderer: { items: [
      { gridPlaylistRenderer: { playlistId: 'WL', title: { simpleText: 'Later' }, isEditable: true } },
      { playlistRenderer: { playlistId: 'mine', title: { runs: [{ text: 'My playlist' }] }, isEditable: true } },
      { continuationItemViewModel: { continuationCommand: { innertubeCommand: { continuationCommand: { token: 'more' } } } } },
    ] } }] } },
  ] } } }).mockResolvedValueOnce({ continuationContents: { gridContinuation: { items: [
    { playlistRenderer: { playlistId: 'LL', isEditable: false } },
    { videoRenderer: { menu: [card('not-a-playlist-row')] } },
  ] } } });
  expect(await readCatalog(browse)).toMatchObject([
    { id: 'WL', title: 'Later', access: 'system' },
    { id: 'mine', title: 'My playlist', access: 'owned' },
    { id: 'LL', title: 'Liked videos', access: 'system' },
  ]);
});

it('stops on repeated tokens and unreadable pages without reporting a partial list', async () => {
  const browse = vi.fn().mockResolvedValueOnce(feed([card('first'), next])).mockResolvedValueOnce({
    onResponseReceivedEndpoints: [{ reloadContinuationItemsCommand: { continuationItems: [next] } }],
  });
  await expect(readCatalog(browse)).rejects.toThrow(/stalled/);
  expect(browse).toHaveBeenCalledTimes(2);
  await expect(readCatalog(async () => ({}))).rejects.toThrow(/playlist/i);
  await expect(readCatalog(async () => feed([{ unknownRenderer: {} }]))).rejects.toThrow(/playlist/i);
  expect(await readCatalog(async () => feed([]))).toEqual([]);
});

it('accepts an empty last page after a legacy grid continuation', async () => {
  const browse = vi.fn().mockResolvedValueOnce({ contents: { gridRenderer: {
    items: [card('one')], continuations: [{ nextContinuationData: { continuation: 'end' } }],
  } } }).mockResolvedValueOnce({ onResponseReceivedActions: [
    { appendContinuationItemsAction: { continuationItems: [] } },
  ] });
  expect(await readCatalog(browse)).toMatchObject([{ id: 'one' }]);
  expect(browse).toHaveBeenLastCalledWith({ continuation: 'end' });
});

it('reads playlist links, cover images and comma-separated counts without following filter chips', async () => {
  const playlist = { lockupViewModel: {
    contentId: 'preview',
    metadata: { lockupMetadataViewModel: { title: { content: 'All episodes' } } },
    contentImage: { collectionThumbnailViewModel: {
      primaryThumbnail: { thumbnailViewModel: { image: { sources: [{ url: 'cover.jpg' }] } } },
      overlays: [{ label: '1,234 videos' }],
    } },
    rendererContext: { commandContext: { onTap: { innertubeCommand: {
      browseEndpoint: { browseId: 'VLPLall' },
    } } } },
  } };
  const browse = vi.fn().mockResolvedValue(feed([
    { chipCloudRenderer: { chips: [next] } }, { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_VIDEO' } },
    playlist, card('PLall'), card('WLactual'),
  ]));
  expect(await readCatalog(browse)).toMatchObject([
    { id: 'PLall', title: 'All episodes', videoCount: 1234, thumbnail: 'cover.jpg' },
    { id: 'WLactual', title: 'WLactual' },
  ]);
  expect(browse).toHaveBeenCalledOnce();
});

it('reports an unreadable continuation instead of silently truncating the catalog', async () => {
  const browse = vi.fn().mockResolvedValueOnce(feed([card('PLone'), next])).mockResolvedValueOnce({});
  await expect(readCatalog(browse)).rejects.toThrow(/next page/);
});

it('skips filter updates before the playlist continuation', async () => {
  const browse = vi.fn().mockResolvedValueOnce(feed([card('first'), next])).mockResolvedValueOnce({
    onResponseReceivedCommands: [
      { reloadContinuationItemsCommand: { continuationItems: [{ chipCloudRenderer: { chips: [next] } }] } },
      { appendContinuationItemsAction: { continuationItems: [card('second')] } },
    ],
  });
  expect((await readCatalog(browse)).map(p => p.id)).toEqual(['first', 'second']);
  expect(browse).toHaveBeenCalledTimes(2);
});

it('rejects unknown continuation rows instead of returning only the first page', async () => {
  const browse = vi.fn().mockResolvedValueOnce(feed([card('first'), next])).mockResolvedValueOnce({
    onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [{ unknownRenderer: {} }] } }],
  });
  await expect(readCatalog(browse)).rejects.toThrow(/next page/);
});
