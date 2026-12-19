import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const id = 'nutube';
const getURL = (path: string) => `chrome-extension://${id}/${path}`;
const sender = { id, url: getURL('dashboard.html?surface=sidepanel') };
const message = { type: 'GET_PLAYLISTS' };
const tabs = {
  query: vi.fn(), create: vi.fn(), get: vi.fn(), sendMessage: vi.fn(),
  onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
};
const executeScript = vi.fn();
const onMessage = vi.fn();
const onClicked = vi.fn();
const onCommand = vi.fn();
const sidePanel = { setOptions: vi.fn(), open: vi.fn() };
const notify = vi.fn();

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal('chrome', {
    tabs, sidePanel, scripting: { executeScript },
    action: { onClicked: { addListener: onClicked } },
    commands: { onCommand: { addListener: onCommand } },
    runtime: { id, getURL, sendMessage: notify, onMessage: { addListener: onMessage } },
  });
  await import('../src/background');
  tabs.sendMessage.mockResolvedValue({ success: true, data: [] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function dispatch(payload: object = message, from: chrome.runtime.MessageSender = sender) {
  const respond = vi.fn();
  const pending = onMessage.mock.calls[0][0](payload, from, respond);
  return { pending, respond };
}

it('relays to the active ready tab instead of the first matching tab', async () => {
  tabs.query.mockResolvedValue([
    { id: 1, status: 'complete' }, { id: 2, active: true, status: 'complete' },
  ]);
  const { respond, pending } = dispatch();
  expect(pending).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(tabs.sendMessage).toHaveBeenCalledWith(2, message);
  expect(respond).toHaveBeenCalledWith({ success: true, data: [] });
});

it.each([{}, { id, url: getURL('dashboard.html.other') }, { id: 'other', url: sender.url },
  { id, url: 'https://www.youtube.com/' }])('ignores data commands from %j', from => {
  expect(dispatch(message, from).pending).toBe(false);
  expect(tabs.query).not.toHaveBeenCalled();
});

it('reports unsupported commands without opening a tab', () => {
  expect(dispatch({ type: 'UNKNOWN' }).respond).toHaveBeenCalledWith({
    success: false, error: 'Unsupported message type',
  });
  expect(tabs.query).not.toHaveBeenCalled();
});

it('shares one new tab and handles completion before listener registration', async () => {
  tabs.query.mockResolvedValue([]);
  tabs.create.mockResolvedValue({ id: 4, status: 'loading' });
  tabs.get.mockResolvedValue({ id: 4, status: 'complete' });
  const first = dispatch();
  const second = dispatch();
  await vi.advanceTimersByTimeAsync(0);
  expect(tabs.create).toHaveBeenCalledTimes(1);
  expect(first.respond).toHaveBeenCalledOnce();
  expect(second.respond).toHaveBeenCalledOnce();
  expect(tabs.onUpdated.removeListener).toHaveBeenCalledWith(tabs.onUpdated.addListener.mock.calls[0][0]);
  expect(vi.getTimerCount()).toBe(0);
});

it('waits for the chosen loading tab, ignoring unrelated updates', async () => {
  tabs.query.mockResolvedValue([{ id: 8, status: 'loading' }]);
  tabs.get.mockResolvedValue({ id: 8, status: 'loading' });
  const { respond } = dispatch();
  await vi.advanceTimersByTimeAsync(0);
  const update = tabs.onUpdated.addListener.mock.calls[0][0];
  update(7, { status: 'complete' });
  expect(respond).not.toHaveBeenCalled();
  update(8, { status: 'complete' });
  await vi.advanceTimersByTimeAsync(0);
  expect(tabs.sendMessage).toHaveBeenCalledWith(8, message);
  expect(tabs.onUpdated.removeListener).toHaveBeenCalledWith(update);
  expect(vi.getTimerCount()).toBe(0);
});

it('releases the listener and returns an explicit load timeout', async () => {
  tabs.query.mockResolvedValue([]);
  tabs.create.mockResolvedValue({ id: 4, status: 'loading' });
  tabs.get.mockResolvedValue({ id: 4, status: 'loading' });
  const { respond } = dispatch();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(respond).toHaveBeenCalledWith({ success: false, error: 'Timeout waiting for YouTube tab to load' });
  expect(tabs.onUpdated.removeListener).toHaveBeenCalledOnce();
});

it('reports an unusable tab instead of sending to it', async () => {
  tabs.query.mockResolvedValue([{ status: 'complete' }]);
  const { respond } = dispatch();
  await vi.advanceTimersByTimeAsync(0);
  expect(respond).toHaveBeenCalledWith({ success: false, error: 'Could not get YouTube tab ID' });
});

it('stops after three failed deliveries', async () => {
  tabs.query.mockResolvedValue([{ id: 5, status: 'complete' }]);
  tabs.sendMessage.mockRejectedValue(new Error('offline'));
  const { respond } = dispatch();
  await vi.advanceTimersByTimeAsync(1000);
  expect(executeScript).toHaveBeenCalledTimes(2);
  expect(respond).toHaveBeenCalledWith({
    success: false, error: 'Failed to communicate with YouTube tab after 3 attempts: offline',
  });
});

it('opens the dashboard from the toolbar and keyboard', async () => {
  onClicked.mock.calls[0][0]();
  await onCommand.mock.calls[0][0]('open-dashboard');
  expect(tabs.create).toHaveBeenCalledTimes(2);
  expect(tabs.create).toHaveBeenCalledWith({ url: getURL('dashboard.html') });
  expect(notify).toHaveBeenCalledWith({ type: 'FOCUS_NUTUBE_UI', surface: 'dashboard' });
});

it('only accepts internal control messages and requires a tab for the panel', () => {
  expect(dispatch({ type: 'OPEN_DASHBOARD' }, {}).respond).toHaveBeenCalledWith({
    success: false, error: 'Untrusted sender.',
  });
  expect(dispatch({ type: 'OPEN_DASHBOARD' }, { id }).respond).toHaveBeenCalledWith({ success: true });
  expect(dispatch({ type: 'OPEN_SIDE_PANEL' }).respond).toHaveBeenCalledWith({
    success: false, error: 'No tab id for side panel.',
  });
});

it('opens the panel on the requested tab and notifies the UI', async () => {
  const { respond } = dispatch({ type: 'OPEN_SIDE_PANEL', tabId: 12 });
  await vi.advanceTimersByTimeAsync(0);
  expect(sidePanel.open).toHaveBeenCalledWith({ tabId: 12 });
  expect(notify).toHaveBeenCalledWith({ type: 'FOCUS_NUTUBE_UI', surface: 'sidepanel' });
  expect(respond).toHaveBeenCalledWith({ success: true });
});

it('blocks overlapping order saves and never replays an edit after losing the reply', async () => {
  tabs.query.mockResolvedValue([{ id: 7, status: 'complete' }]);
  tabs.sendMessage.mockRejectedValue(new Error('port closed'));
  const first = dispatch({ type: 'SAVE_ORDER' });
  const other = dispatch({ type: 'SAVE_ORDER' });
  expect(other.respond).toHaveBeenCalledWith({ success: false, error: expect.stringMatching(/Already/) });
  await vi.advanceTimersByTimeAsync(2000);
  expect(first.respond).toHaveBeenCalledWith({ success: false, error: expect.stringMatching(/Lost/) });
  expect(tabs.sendMessage).toHaveBeenCalledOnce();
  expect(executeScript).not.toHaveBeenCalled();
});
