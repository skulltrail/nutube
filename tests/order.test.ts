import { expect, it, vi } from 'vitest';
import { arrange, entryIds, planMoves, saveOrder } from '../src/order';
import { parseVideoItem } from '../src/parsers';

const video = (setVideoId: string) => parseVideoItem({ playlistVideoRenderer: { setVideoId, videoId: 'same' } })!;
const ids = ['a', 'b', 'c', 'd'];

it('uses stable numbers across multiple moves and keeps group order', () => {
  expect(arrange(ids, '4 before 2\n  1 after 3')).toEqual(['d', 'b', 'c', 'a']);
  expect(arrange(ids, '4 3 after 1')).toEqual(['a', 'd', 'c', 'b']);
  expect(arrange(ids, '')).toEqual(ids);
  expect(entryIds(ids.map(video))).toEqual(ids);
  expect(() => entryIds([video('a'), video('a')])).toThrow();
  expect(() => entryIds([{ ...video('a'), setVideoId: undefined }])).toThrow();
});

it.each(['1 before 1', '2 before 7', '0 after 1', '1 1 before 2', 'delete 2',
  '1 before 2\n2 after 3', '2 before 1\n3 after 2'])('rejects ambiguous or invalid moves %s', text => {
  expect(() => arrange(ids, text)).toThrow();
});

function simulate(start: string[], actions: ReturnType<typeof planMoves>) {
  const result = [...start];
  for (const action of actions) {
    result.splice(result.indexOf(action.setVideoId), 1);
    const before = action.movedSetVideoIdSuccessor;
    const anchor = result.indexOf(before ?? action.movedSetVideoIdPredecessor!);
    expect(anchor).toBeGreaterThanOrEqual(0);
    result.splice(anchor + Number(!before), 0, action.setVideoId);
  }
  return result;
}

it('achieves every five-item order with a minimum number of moves', () => {
  const original = [...ids, 'e'];
  // Independent shortest paths by single-item reinsertion.
  const distance = new Map([[original.join(''), 0]]);
  for (const [key, moves] of distance) {
    const items = [...key];
    const actions = planMoves(original, items);
    expect(actions).toHaveLength(moves);
    expect(simulate(original, actions)).toEqual(items);
    for (const id of items) {
      for (let i = 0; i < items.length; i++) {
        const next = items.filter(item => item !== id);
        next.splice(i, 0, id);
        if (!distance.has(next.join(''))) distance.set(next.join(''), moves + 1);
      }
    }
  }
  expect(distance.size).toBe(120);
});

it('folds 13 new saves into a 164-video queue in one verified edit', async () => {
  const start = Array.from({ length: 164 }, (_, i) => String(i + 1));
  const target = arrange(start, '152 before 85\n153 157 after 61\n154 after 135\n155 before 41\n156 after 147\n158 before 92\n159 after 27\n160 before 97\n161 after 107\n162 before 105\n163 after 38\n164 before 151');
  let server = start;
  const read = vi.fn(async () => server.map(video));
  const write = vi.fn(async actions => {
    expect(actions).toHaveLength(13);
    server = simulate(server, actions);
    return { status: 'STATUS_SUCCEEDED' };
  });
  const saved = await saveOrder(start, target, read, write);
  expect(entryIds(saved)).toEqual(target);
  expect(write).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledTimes(2);
});

it('never writes invalid, stale, oversized or unchanged plans', async () => {
  const read = async () => ids.map(video);
  const write = vi.fn();
  for (const bad of [[], ['a','a','c','d'], ['a','b','c','x']]) {
    await expect(saveOrder(ids, bad, read, write)).rejects.toThrow(/exactly once/);
  }
  const big = Array.from({ length: 30 }, (_, i) => String(i));
  await expect(saveOrder(big, [...big].reverse(), read, write)).rejects.toThrow(/Limit/);
  await expect(saveOrder(ids, ids, async () => [...ids].reverse().map(video), write)).rejects.toThrow(/changed/);
  await saveOrder(ids, ids, read, write);
  expect(write).not.toHaveBeenCalled();
});

it.each(['409', '429', 'failed', 'partial'])('stops after an uncertain or rejected save (%s)', async reason => {
  const read = vi.fn(async () => ids.map(video));
  const write = vi.fn(async () => {
    if (reason === 'failed') return { status: 'STATUS_FAILED' };
    if (reason === 'partial') return {};
    throw new Error(reason);
  });
  await expect(saveOrder(ids, [...ids].reverse(), read, write)).rejects.toThrow();
  expect(write).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledTimes(reason === 'partial' ? 2 : 1);
});
