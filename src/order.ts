import type { Video } from './parsers';

export const moveLimit = 25;

export function entryIds(videos: Video[]): string[] {
  const ids = videos.map(video => video.setVideoId);
  if (ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) {
    throw new Error('Missing or duplicate playlist entry IDs. Refresh Watch Later.');
  }
  return ids as string[];
}

// All numbers refer to the original list, including after earlier insertions.
export function arrange(ids: string[], text: string): string[] {
  let order = ids.slice();
  const moved = new Set<string>();
  const anchors = new Set<string>();
  for (const line of text.trim().split(/\n/)) {
    if (!line.trim()) continue;
    const match = line.trim().match(/^([1-9]\d*(?:\s+[1-9]\d*)*)\s+(before|after)\s+([1-9]\d*)$/);
    if (!match) throw new Error('Use one move per line, like “8 9 before 2”.');
    const anchor = ids[Number(match[3]) - 1];
    const group = match[1].split(/\s+/).map(n => ids[Number(n) - 1]);
    if (!anchor || group.some(id => !id)) throw new Error('Row outside the current queue.');
    anchors.add(anchor);
    for (const id of group) {
      if (moved.has(id)) throw new Error('Move each row only once.');
      moved.add(id);
    }
    if (moved.has(anchor) || group.some(id => anchors.has(id))) throw new Error('Use a stationary row as the destination.');
    order = order.filter(id => !group.includes(id));
    order.splice(order.indexOf(anchor) + Number(match[2] === 'after'), 0, ...group);
  }
  return order;
}

// Keep a longest increasing subsequence of the original positions. Every other
// entry needs exactly one move, regardless of its distance from the destination.
export function planMoves(original: string[], target: string[]) {
  const ranks = new Map(original.map((id, i) => [id, i]));
  if (ranks.size !== original.length || target.length !== original.length ||
      new Set(target).size !== target.length || target.some(id => !ranks.has(id))) {
    throw new Error('Expected each original playlist entry exactly once.');
  }
  const tails: number[] = [];
  const previous: number[] = [];
  target.forEach((id, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (ranks.get(target[tails[mid]])! < ranks.get(id)!) lo = mid + 1;
      else hi = mid;
    }
    previous[i] = tails[lo - 1] ?? -1;
    tails[lo] = i;
  });
  const keep = new Set<number>();
  const last = tails.at(-1) ?? -1;
  for (let i = last; i >= 0; i = previous[i]) keep.add(i);
  const actions = [];
  for (let i = last - 1; i >= 0; i--) {
    if (!keep.has(i)) actions.push({
      action: 'ACTION_MOVE_VIDEO_BEFORE', setVideoId: target[i], movedSetVideoIdSuccessor: target[i + 1],
    });
  }
  for (let i = last + 1; i < target.length; i++) {
    actions.push({
      action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId: target[i], movedSetVideoIdPredecessor: target[i - 1],
    });
  }
  return actions;
}

export async function saveOrder(original: string[], target: string[], read: () => Promise<Video[]>,
  write: (actions: ReturnType<typeof planMoves>) => Promise<any>) {
  const actions = planMoves(original, target);
  if (actions.length > moveLimit) throw new Error(`Limit each plan to ${moveLimit} moves.`);
  const current = await read();
  if (entryIds(current).some((id, i) => id !== original[i]) || current.length !== original.length) {
    throw new Error('Watch Later changed. Reopen the organizer and make a fresh plan.');
  }
  if (!actions.length) return current;
  const result = await write(actions);
  if (result?.error || (result?.status && result.status !== 'STATUS_SUCCEEDED')) {
    throw new Error('YouTube did not confirm the edit. Check Watch Later before planning again.');
  }
  const saved = await read();
  if (entryIds(saved).some((id, i) => id !== target[i]) || saved.length !== target.length) {
    throw new Error('The saved order differs from the preview. Check Watch Later before planning again.');
  }
  return saved;
}
