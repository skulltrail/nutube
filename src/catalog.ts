import { continuationToken, playlistAccess, type Browse, type PlaylistAccess } from './playlist';

export interface Playlist {
  id: string;
  title: string;
  videoCount: number;
  thumbnail?: string;
  access?: PlaylistAccess;
}

function extractPlaylistThumbnail(lockup: any): string {
  const imageCandidates = [
    lockup.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image?.sources,
    lockup.contentImage?.collectionThumbnailViewModel?.stackedThumbnails?.[0]?.thumbnailViewModel?.image?.sources,
    lockup.contentImage?.thumbnailViewModel?.image?.sources,
    lockup.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image?.sources,
    lockup.collectionThumbnailViewModel?.stackedThumbnails?.[0]?.thumbnailViewModel?.image?.sources,
  ];

  for (const sources of imageCandidates) {
    const url = sources?.[0]?.url;
    if (url) {
      return url;
    }
  }

  return '';
}

// Badge and accessibility labels vary between YouTube's grid layouts.
export function findVideoCountInObject(obj: any): number {
  if (!obj || typeof obj !== 'object') return 0;
  for (const key of ['text', 'content', 'simpleText', 'label']) {
    const value = obj[key];
    if (typeof value === 'string') {
      const match = value.match(/(\d[\d,]*)\s*video/i);
      if (match) {
        return Number(match[1].replaceAll(',', ''));
      }
    }
  }

  for (const value of Object.values(obj)) {
    const count = findVideoCountInObject(value);
    if (count) return count;
  }

  return 0;
}

function playlistCard(row: any): Playlist | undefined {
  const lockup = row.lockupViewModel;
  const renderer = row.gridPlaylistRenderer ?? row.playlistRenderer;
  if (!lockup && !renderer) return;
  const command = lockup?.rendererContext?.commandContext?.onTap?.innertubeCommand;
  const browseId = command?.browseEndpoint?.browseId;
  const linkedId = browseId?.startsWith('VL') ? browseId.slice(2) : undefined;
  if (lockup && lockup.contentType !== 'LOCKUP_CONTENT_TYPE_PLAYLIST' &&
      !linkedId && !lockup.contentImage?.collectionThumbnailViewModel) return;

  const id = renderer?.playlistId ?? linkedId ?? command?.watchEndpoint?.playlistId ?? lockup?.contentId;
  if (!id) return;
  const title = lockup?.metadata?.lockupMetadataViewModel?.title?.content ??
    renderer?.title?.simpleText ?? renderer?.title?.runs?.map((run: any) => run.text).join('');
  const count = renderer?.videoCount ?? renderer?.videoCountText?.runs?.[0]?.text;
  return {
    id,
    title: title || (id === 'WL' ? 'Watch Later' : id === 'LL' ? 'Liked videos' : 'Unknown'),
    access: playlistAccess(lockup ?? renderer, id),
    videoCount: Number(String(count).replaceAll(',', '')) || findVideoCountInObject(lockup?.contentImage) ||
      findVideoCountInObject(lockup?.metadata ?? renderer),
    thumbnail: lockup ? extractPlaylistThumbnail(lockup) : renderer.thumbnail?.thumbnails?.[0]?.url,
  };
}

// Only descend through feed containers. Menus and filter chips can link to
// playlists or continuations outside the currently selected library.
function collectRows(node: any, lists: Map<string, Playlist>, tokens: Set<string>): boolean {
  if (!node || typeof node !== 'object') return false;
  if (Array.isArray(node)) {
    let recognized = node.length === 0;
    for (const item of node) {
      if (collectRows(item, lists, tokens)) recognized = true;
    }
    return recognized;
  }
  const more = node.continuationItemRenderer ?? node.continuationItemViewModel;
  if (more) {
    tokens.add(continuationToken(more));
    return true;
  }
  const card = playlistCard(node);
  if (card) {
    if (!lists.has(card.id)) lists.set(card.id, card);
    return true;
  }
  const columns = node.twoColumnBrowseResultsRenderer ?? node.singleColumnBrowseResultsRenderer;
  if (columns) {
    const tabs = (columns.tabs ?? []).map((tab: any) => tab.tabRenderer);
    const selected = tabs.find((tab: any) => tab?.selected) ?? tabs.find((tab: any) => tab?.content);
    return collectRows(selected?.content, lists, tokens);
  }
  const next = node.continuations?.[0]?.nextContinuationData?.continuation;
  if (next && typeof next !== 'string') throw new Error('Invalid playlist continuation token.');
  if (next) tokens.add(next);
  const children = node.richGridRenderer ?? node.richItemRenderer?.content ?? node.sectionListRenderer ??
    node.itemSectionRenderer ?? node.gridRenderer ?? node.shelfRenderer?.content ??
    node.expandedShelfContentsRenderer ?? node.horizontalListRenderer ?? node.contents ?? node.items;
  return collectRows(children, lists, tokens) || Boolean(next);
}

function collectNextPage(data: any, lists: Map<string, Playlist>, tokens: Set<string>) {
  const direct = data.continuationContents;
  const page = direct?.gridContinuation ?? direct?.richGridContinuation ??
    direct?.sectionListContinuation ?? direct?.itemSectionContinuation;
  if (page && collectRows(page, lists, tokens)) return;
  // A filter update can precede the actual grid in the same response.
  let empty = false;
  for (const group of [data.onResponseReceivedActions, data.onResponseReceivedEndpoints, data.onResponseReceivedCommands]) {
    for (const command of group ?? []) {
      const items = (command.appendContinuationItemsAction ?? command.reloadContinuationItemsCommand)?.continuationItems;
      if (!Array.isArray(items)) continue;
      if (items.length === 0) empty = true;
      else if (collectRows(items, lists, tokens)) return;
    }
  }
  if (!empty) throw new Error('Could not read the next page of YouTube playlists.');
}

export async function readCatalog(browse: Browse): Promise<Playlist[]> {
  // /feed/playlists includes saved and built-in playlists. FElibrary is a short preview.
  const first = await browse({ browseId: 'FEplaylist_aggregation' });
  const lists = new Map<string, Playlist>();
  const tokens = new Set<string>();
  const seen = new Set<string>();
  if (!collectRows(first.contents, lists, tokens)) throw new Error('Could not load YouTube playlists.');
  while (tokens.size) {
    const [token] = tokens;
    if (seen.has(token) || seen.size >= 100) throw new Error('YouTube playlist pagination stalled.');
    tokens.delete(token);
    seen.add(token);
    collectNextPage(await browse({ continuation: token }), lists, tokens);
  }
  return [...lists.values()];
}
