import { parseLockupViewModel, parseVideoItem, type Video } from './parsers';

export type Browse = (body: { browseId: string } | { continuation: string }) => Promise<any>;

export type PlaylistAccess = 'owned' | 'saved' | 'system';

// Only inspect controls for this playlist. The page also contains menus for
// individual videos, recommendations and other playlists.
function controlAccess(node: any, id: string): PlaylistAccess | undefined {
  if (!node || typeof node !== 'object') return;
  if (node.likeEndpoint?.target?.playlistId === id) return 'saved';
  if (node.deletePlaylistEndpoint?.playlistId === id || node.playlistDeleteEndpoint?.playlistId === id) return 'owned';
  if (node.toggleButtonViewModel?.toggledButtonViewModel?.buttonViewModel?.iconName === 'PLAYLIST_ADD_CHECK' ||
      node.toggleButtonRenderer?.defaultIcon?.iconType === 'PLAYLIST_ADD') return 'saved';
  for (const value of Object.values(node)) {
    const access = controlAccess(value, id);
    if (access) return access;
  }
}

export function playlistAccess(data: any, id: string): PlaylistAccess | undefined {
  if (id === 'WL' || id === 'LL') return 'system';
  const header = data.header?.playlistHeaderRenderer ?? data;
  const owned = header.isOwned ?? header.isEditable;
  if (typeof owned === 'boolean') return owned ? 'owned' : 'saved';
  const controls = data.header || data.sidebar ? [data.header, data.sidebar] : data;
  const access = controlAccess(controls, id);
  if (access) return access;
  const list = initialList(data, '');
  if (typeof list?.isEditable === 'boolean') return list.isEditable ? 'owned' : 'saved';
}

// A saved playlist can be a flat list of video lockups. The continuation
// outside its item section belongs to recommendations, even on short lists.
function lockupList(section: any, playlistId: string) {
  if (!section?.contents || !playlistId) return;
  const contents = section.contents.filter((item: any) => {
    if (item.continuationItemViewModel || item.continuationItemRenderer) return true;
    const lockup = item.lockupViewModel;
    if (!lockup) return false;
    const command = lockup.rendererContext?.commandContext?.onTap?.innertubeCommand;
    return (command?.watchEndpoint?.playlistId ?? section.targetId) === playlistId;
  });
  if (contents.some((item: any) => item.lockupViewModel)) return { contents };
}

// Restrict traversal to the playlist, never recommendations or the page's other feeds.
function initialList(data: any, playlistId: string) {
  const columns = data.contents?.twoColumnBrowseResultsRenderer ?? data.contents?.singleColumnBrowseResultsRenderer;
  for (const tab of columns?.tabs ?? []) {
    const content = tab.tabRenderer?.content;
    if (content?.playlistVideoListRenderer) return content.playlistVideoListRenderer;
    for (const section of content?.sectionListRenderer?.contents ?? []) {
      for (const item of section.itemSectionRenderer?.contents ?? [section]) {
        if (item.playlistVideoListRenderer) return item.playlistVideoListRenderer;
      }
      const list = lockupList(section.itemSectionRenderer, playlistId);
      if (list) return list;
    }
  }
}

function nextList(data: any, playlistId: string) {
  const direct = data.continuationContents?.playlistVideoListContinuation;
  if (direct) return direct;
  for (const commands of [data.onResponseReceivedActions, data.onResponseReceivedEndpoints, data.onResponseReceivedCommands]) {
    for (const command of commands ?? []) {
      const action = command.appendContinuationItemsAction ?? command.reloadContinuationItemsCommand;
      const items = action?.continuationItems;
      if (items?.some((item: any) => item.playlistVideoRenderer || item.playlistPanelVideoRenderer)) {
        return { contents: items };
      }
      const list = lockupList({ contents: items, targetId: action?.targetId }, playlistId);
      if (list) return list;
    }
  }
  throw new Error('YouTube returned an unreadable playlist page.');
}

export function playlistVideoCount(data: any): number | undefined {
  const header = data.header?.playlistHeaderRenderer;
  const sidebar = data.sidebar?.playlistSidebarRenderer?.items?.find((item: any) => item.playlistSidebarPrimaryInfoRenderer);
  const count = header?.numVideosText;
  const stats = [...(header?.stats ?? []), ...(sidebar?.playlistSidebarPrimaryInfoRenderer?.stats ?? [])];
  const text = (value: any) => value?.simpleText ?? value?.runs?.map((run: any) => run.text).join('') ?? '';
  const number = text(count).match(/^([\d,]+)(?:\s|$)/)?.[1];
  if (number) return Number(number.replaceAll(',', ''));
  const labels = data.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.metadata?.contentMetadataViewModel?.metadataRows ?? [];
  const fields = labels.flatMap((row: any) => row.metadataParts?.map((part: any) => part.text?.content) ?? []);
  for (const value of [...stats.map(text), ...fields]) {
    const match = value?.trim().match(/^([\d,]+)\s+videos?$/i);
    if (match) return Number(match[1].replaceAll(',', ''));
  }
}

export function continuationToken(more: any): string {
  const endpoint = more.continuationEndpoint ?? more.button?.buttonRenderer?.command ??
    more.continuationCommand?.innertubeCommand;
  const token = endpoint?.continuationCommand?.token ?? endpoint?.commandExecutorCommand?.commands
    ?.find((cmd: any) => cmd.continuationCommand)?.continuationCommand.token;
  if (!token || typeof token !== 'string') throw new Error('Missing playlist continuation token.');
  return token;
}

export async function readPlaylist(browseId: string, browse: Browse, strict = false): Promise<Video[]> {
  const data = await browse({ browseId });
  const total = playlistVideoCount(data);
  const videos: Video[] = [];
  const seen = new Set<string>();
  const playlistId = strict ? '' : browseId.slice(2);
  let page = initialList(data, playlistId);
  if (!page && total === 0) return [];
  for (;;) {
    if (!Array.isArray(page?.contents)) throw new Error('Could not read the YouTube playlist.');
    let token = page.continuations?.[0]?.nextContinuationData?.continuation;
    for (const item of page.contents) {
      const more = item.continuationItemRenderer ?? item.continuationItemViewModel;
      if (more) {
        token = continuationToken(more);
      } else {
        const video = parseVideoItem(item) ?? (!strict && parseLockupViewModel(item.lockupViewModel));
        if (video) videos.push(video);
        else if (strict) throw new Error('Unknown playlist entry. Cannot verify the full queue.');
      }
    }
    if (!token) break;
    if (typeof token !== 'string' || seen.has(token) || seen.size >= 100) {
      throw new Error('Playlist pagination stalled. Stopped loading.');
    }
    seen.add(token);
    page = nextList(await browse({ continuation: token }), playlistId);
  }
  if (strict && (total !== undefined ? videos.length !== total : videos.length > 0 && videos.length % 100 === 0)) {
    throw new Error(`Loaded ${videos.length} videos. Could not confirm the full queue${total === undefined ? '' : ' of ' + total}.`);
  }
  return videos;
}
