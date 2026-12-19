/**
 * NuTube Background Service Worker
 *
 * This service worker acts as a message relay between the dashboard UI and the
 * content script running on YouTube pages.
 *
 * ARCHITECTURE OVERVIEW:
 * ┌─────────────┐     chrome.runtime     ┌──────────────────┐     chrome.tabs     ┌─────────────┐
 * │  Dashboard  │ ──────────────────────►│ Background Worker│ ───────────────────►│Content Script│
 * │ (dashboard) │ ◄────────────────────── │   (background)   │ ◄───────────────────│  (content)   │
 * └─────────────┘     sendResponse        └──────────────────┘    sendResponse     └─────────────┘
 *
 * MESSAGE FLOW:
 * 1. Dashboard sends message via chrome.runtime.sendMessage()
 * 2. Background worker receives message, validates source
 * 3. Background worker finds/creates YouTube tab
 * 4. Background worker relays message via chrome.tabs.sendMessage()
 * 5. Content script executes InnerTube API call
 * 6. Response flows back through the same chain
 *
 * WHY THIS ARCHITECTURE?
 * - Content scripts can only run on matching URL patterns (youtube.com)
 * - Content scripts have access to YouTube's session cookies and can make
 *   authenticated InnerTube API requests
 * - The dashboard runs as an extension page without YouTube context
 * - The background worker bridges these two isolated contexts
 *
 * SINGLETON TAB MANAGEMENT:
 * Uses youTubeTabPromise to prevent race conditions when multiple messages
 * arrive simultaneously - ensures only one YouTube tab is created/reused.
 */

import { MessageType } from './types';

type ControlMessage = { type: 'OPEN_DASHBOARD' } | { type: 'OPEN_SIDE_PANEL'; tabId?: number };

// Singleton promise to prevent race conditions when multiple messages arrive simultaneously
let youTubeTabPromise: Promise<chrome.tabs.Tab> | null = null;
const sidePanelApi = (chrome as any).sidePanel;
const sidebarActionApi = (chrome as any).sidebarAction;
const SIDE_PANEL_PATH = 'dashboard.html?surface=sidepanel';

async function notifyDashboardFocusTarget(surface: 'sidepanel' | 'dashboard'): Promise<void> {
  try {
    await chrome.runtime.sendMessage({ type: 'FOCUS_NUTUBE_UI', surface });
  } catch {
    // No receiver yet is fine; dashboard may not be open.
  }
}

async function openSidePanel(tabId: number): Promise<void> {
  if (sidePanelApi) {
    await sidePanelApi.setOptions({
      tabId,
      path: SIDE_PANEL_PATH,
      enabled: true,
    });
    await sidePanelApi.open({ tabId });
  } else if (sidebarActionApi) {
    await sidebarActionApi.open();
  } else {
    throw new Error('Side panel API unavailable in this browser.');
  }

  await notifyDashboardFocusTarget('sidepanel');
}

const relayableMessageTypes = new Set<string>([
  'PING',
  'GET_WATCH_LATER',
  'GET_ORDER',
  'SAVE_ORDER',
  'GET_SUBSCRIPTIONS',
  'GET_MORE_SUBSCRIPTIONS',
  'GET_PLAYLISTS',
  'REMOVE_FROM_WATCH_LATER',
  'ADD_TO_PLAYLIST',
  'ADD_TO_WATCH_LATER',
  'MOVE_TO_TOP',
  'MOVE_TO_BOTTOM',
  'MOVE_TO_PLAYLIST',
  'GET_CHANNELS',
  'GET_MORE_CHANNELS',
  'UNSUBSCRIBE',
  'SUBSCRIBE',
  'GET_CHANNEL_SUGGESTIONS',
  'GET_CHANNEL_VIDEOS',
  'GET_PLAYLIST_VIDEOS',
  'REMOVE_FROM_PLAYLIST',
  'CREATE_PLAYLIST',
  'REMOVE_FROM_LIBRARY',
  'DELETE_PLAYLIST',
  'RENAME_PLAYLIST',
  'MOVE_PLAYLIST_VIDEO',
]);

function isControlMessage(message: unknown): message is ControlMessage {
  if (!message || typeof message !== 'object') return false;
  const type = (message as { type?: unknown }).type;
  return type === 'OPEN_DASHBOARD' || type === 'OPEN_SIDE_PANEL';
}

function isRelayableMessage(message: unknown): message is MessageType {
  if (!message || typeof message !== 'object') return false;
  const type = (message as { type?: unknown }).type;
  return typeof type === 'string' && relayableMessageTypes.has(type);
}

function isTrustedExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id || !sender.url) return false;

  const allowedPaths = ['dashboard.html', 'options.html'];
  const page = sender.url.split(/[?#]/, 1)[0];
  return allowedPaths.some((path) => page === chrome.runtime.getURL(path));
}

// Find an existing YouTube tab or create one
async function getYouTubeTab(): Promise<chrome.tabs.Tab> {
  // If we're already getting/creating a tab, wait for that instead of creating another
  if (youTubeTabPromise) {
    return youTubeTabPromise;
  }

  youTubeTabPromise = getYouTubeTabImpl();
  try {
    return await youTubeTabPromise;
  } finally {
    youTubeTabPromise = null;
  }
}

async function getYouTubeTabImpl(): Promise<chrome.tabs.Tab> {
  // First, try to find an existing YouTube tab
  const tabs = await chrome.tabs.query({
    url: ['https://www.youtube.com/*', 'https://youtube.com/*'],
  });

  const available = tabs.filter(tab => !tab.discarded);
  const ready = available.filter(tab => tab.status === 'complete');
  const tab = ready.find(tab => tab.active) ?? ready[0] ?? available.find(tab => tab.active)
    ?? available[0] ?? await chrome.tabs.create({ url: 'https://www.youtube.com', active: false });
  if (tab.status === 'complete' || tab.id === undefined) return tab;

  const id = tab.id;
  return new Promise<chrome.tabs.Tab>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(listener);
      if (error) reject(error);
      else resolve(tab);
    };
    const listener = (tabId: number, change: chrome.tabs.TabChangeInfo) => {
      if (tabId === id && change.status === 'complete') finish();
    };
    const timeout = setTimeout(() => finish(new Error('Timeout waiting for YouTube tab to load')), 30_000);
    chrome.tabs.onUpdated.addListener(listener);
    // Completion may have fired between query/create and registering the listener.
    chrome.tabs.get(id).then(current => {
      if (current.status === 'complete') finish();
    }, finish);
  });
}

// Send message to content script with retry
async function sendToContentScript(message: MessageType, retryCount = 0): Promise<any> {
  const tab = await getYouTubeTab();

  if (!tab.id) {
    throw new Error('Could not get YouTube tab ID');
  }

  try {
    const response = await chrome.tabs.sendMessage(tab.id, message);
    return response;
  } catch (error: any) {
    // A lost response can mean YouTube already accepted the write.
    if (message.type === 'SAVE_ORDER') throw new Error('Lost the edit response. Check Watch Later before planning again.');
    if (message.type === 'REMOVE_FROM_LIBRARY') throw new Error('Lost the response. Refresh your library to check the playlist.');
    if (retryCount >= 2) {
      throw new Error(`Failed to communicate with YouTube tab after 3 attempts: ${error.message}`);
    }

    // Try injecting the content script
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content.js'],
      });
    } catch (injectError: any) {
      // May already be injected, continue
    }

    // Wait and retry
    await new Promise((resolve) => setTimeout(resolve, 500));
    return sendToContentScript(message, retryCount + 1);
  }
}

let savingOrder = false;

// Handle messages from dashboard
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Control commands are allowed from any page in this extension (including content script).
  if (isControlMessage(message)) {
    if (sender.id !== chrome.runtime.id) {
      sendResponse({ success: false, error: 'Untrusted sender.' });
      return false;
    }

    if (message.type === 'OPEN_DASHBOARD') {
      chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
      sendResponse({ success: true });
      return false;
    }

    const handleOpenSidePanel = async () => {
      try {
        const tabId = message.tabId ?? sender.tab?.id;
        if (!tabId) {
          sendResponse({ success: false, error: 'No tab id for side panel.' });
          return;
        }
        await openSidePanel(tabId);
        sendResponse({ success: true });
      } catch (error: any) {
        sendResponse({ success: false, error: error?.message || String(error) });
      }
    };

    handleOpenSidePanel();
    return true;
  }

  // Only trusted extension pages can relay data operations to content script.
  if (!isTrustedExtensionPage(sender)) {
    return false;
  }

  if (!isRelayableMessage(message)) {
    sendResponse({ success: false, error: 'Unsupported message type' });
    return false;
  }

  const saving = message.type === 'SAVE_ORDER';
  if (saving && savingOrder) {
    sendResponse({ success: false, error: 'Already saving a Watch Later order.' });
    return false;
  }
  if (saving) savingOrder = true;

  // Handle the async operation
  (async () => {
    try {
      const response = await sendToContentScript(message);
      sendResponse(response);
    } catch (error: any) {
      sendResponse({ success: false, error: error.message || String(error) });
    } finally {
      if (saving) savingOrder = false;
    }
  })();

  // Return true to indicate we will send response asynchronously
  return true;
});

// Open dashboard when extension icon is clicked
chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({
    url: chrome.runtime.getURL('dashboard.html'),
  });
  notifyDashboardFocusTarget('dashboard');
});

// Keyboard command handlers for native extension control.
chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'open-dashboard') {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
    notifyDashboardFocusTarget('dashboard');
    return;
  }

  if (command === 'toggle-side-panel') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;

    try {
      await openSidePanel(tab.id);
    } catch (error) {
      console.warn('[NuTube] Failed to open side panel:', error);
    }
  }
});
