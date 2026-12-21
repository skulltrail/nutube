/**
 * E2E tests for NuTube Chrome Extension
 *
 * These tests verify that the extension loads correctly in Chrome,
 * the dashboard opens, and basic functionality works.
 *
 * Note: Chrome extension testing requires:
 * 1. A built extension in the dist/ folder
 * 2. Playwright Chromium with the modern headless implementation
 * 3. Persistent browser context with extension loaded
 */

import { test, expect, chromium, BrowserContext } from '@playwright/test';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

// ES module equivalent of __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Path to the built extension
const EXTENSION_PATH = path.join(__dirname, '..', 'dist');

let context: BrowserContext;
let extensionId: string;

test.describe('NuTube Extension', () => {
  test.beforeAll(async () => {
    // Verify the extension is built
    const manifestPath = path.join(EXTENSION_PATH, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error('Extension not built. Run "npm run build" before running E2E tests.');
    }

    context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
      ],
    });

    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    extensionId = new URL(worker.url()).hostname;
    await context.addInitScript(() => {
      if (location.protocol !== 'chrome-extension:' || location.search === '?relay') return;
      const videos = [
        { id: 'first', setVideoId: 'a', title: 'A "quoted" title & <more>', channel: 'Studio', duration: '1:23', progressPercent: 76, publishedAt: '2 weeks ago' },
        { id: 'second', setVideoId: 'b', title: 'Café recordings', channel: 'Live', duration: '3:45', publishedAt: '1 hour ago', genre: 'Music' },
      ];
      Object.defineProperty(chrome.runtime, 'sendMessage', {
        value: (message: { type: string; target?: string[] }, respond: (result: object) => void) => {
          if (message.type === 'SAVE_ORDER') {
            if (message.target?.join() !== 'b,a') return respond({ success: false });
            videos.reverse();
          }
          const data: Record<string, object[]> = {
            GET_ORDER: videos,
            SAVE_ORDER: videos,
            GET_WATCH_LATER: videos,
            GET_PLAYLISTS: [{ id: 'one', title: 'A "playlist"', videoCount: 3, access: 'owned' }],
            GET_CHANNELS: [{ id: 'two', name: 'A "channel"', subscriberCount: '100' }],
          };
          respond({ success: true, data: data[message.type] ?? [] });
        },
      });
    });
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('extension manifest is valid', async () => {
    const manifestPath = path.join(EXTENSION_PATH, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe('NuTube');
    expect(manifest.version).toBeDefined();
    expect(manifest.permissions).toContain('storage');
    expect(manifest.permissions).not.toContain('cookies');
    expect(manifest.permissions).toContain('tabs');
  });

  test('extension loads successfully', async () => {
    expect(extensionId).toBeDefined();
    expect(extensionId.length).toBeGreaterThan(0);
  });

  test('dashboard page opens', async () => {
    const dashboardUrl = `chrome-extension://${extensionId}/dashboard.html`;
    const page = await context.newPage();

    await page.goto(dashboardUrl);
    await page.waitForLoadState('domcontentloaded');

    // Verify the dashboard loaded by checking for key elements
    const title = await page.title();
    expect(title).toContain('NuTube');

    await page.close();
  });

  test('quoted titles survive rendering as both a tooltip and text', async () => {
    const dashboardUrl = `chrome-extension://${extensionId}/dashboard.html`;
    const page = await context.newPage();

    await page.goto(dashboardUrl);
    const title = page.locator('.video-title').first();
    await expect(title).toHaveText('A "quoted" title & <more>');
    await expect(title).toHaveAttribute('title', 'A "quoted" title & <more>');
    await expect(page.locator('.video-progress')).toHaveAttribute('style', /width: 76%/);
    await expect(page.locator('#playlists-count')).toHaveText('1');
    await page.keyboard.press('m');
    await expect(page.locator('.modal-playlist.focused .playlist-name')).toHaveText('A "playlist"');
    await page.keyboard.press('Escape');
    await page.locator('#tab-channels').click();
    await expect(page.locator('.channel-name')).toHaveAttribute('title', 'A "channel"');
    await page.locator('#tab-playlists').click();
    await expect(page.locator('.playlist-title')).toHaveText('A "playlist"');

    await page.close();
  });

  test('Watch Later views persist locally and leave the organizer in saved order', async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/dashboard.html`);
    await page.locator('#tab-watchlater').click();
    const sort = page.getByRole('combobox', { name: 'Sort Watch Later' });
    const first = page.locator('.video-item').first();
    await expect(sort).toHaveValue('custom');
    await expect(first).toContainText('quoted');
    await page.keyboard.press('Shift+S');
    await expect(sort).toBeFocused();
    await page.keyboard.press('Escape');
    await sort.blur();
    await page.keyboard.press('v');
    await expect(first).toHaveClass(/selected/);
    await sort.selectOption('channel');
    await expect(first).toContainText('Café');
    await expect(page.locator('.video-item.selected')).toHaveCount(0);
    await sort.selectOption('genre');
    await expect(first).toContainText('Live · Music');
    await page.keyboard.press('e');
    const input = page.locator('#nutube-input-dialog-value');
    await input.press('Enter');
    await input.fill('genre:sports');
    await input.press('Enter');
    await expect(first).toContainText('Live · sports');
    await sort.selectOption('oldest');
    await expect(first).toContainText('2 weeks ago');
    await sort.selectOption('newest');
    await expect(first).toContainText('1 hour ago');
    await sort.selectOption('shortest');
    await expect(first).toContainText('1:23');
    await sort.selectOption('longest');
    await page.reload();
    await expect(sort).toHaveValue('longest');
    await expect(first).toContainText('3:45');
    await page.keyboard.press('t');
    await expect(page.getByText(/Choose Custom/)).toBeVisible();
    await page.keyboard.press('Shift+O');
    await expect(page.getByLabel('Original queue').getByRole('listitem').first()).toContainText('quoted');
    await page.keyboard.press('Escape');
    await page.locator('#tab-subscriptions').click();
    await expect(sort).toBeHidden();
    await page.locator('#tab-watchlater').click();
    await page.keyboard.press('Shift+I');
    await expect(sort).toHaveValue('smart');
    await sort.selectOption('custom');
    await expect(first).toContainText('quoted');
    await page.close();
  });

  test('importing a different Watch Later sort clears the previous selection', async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/dashboard.html`);
    await page.locator('#tab-watchlater').click();
    const sort = page.getByRole('combobox', { name: 'Sort Watch Later' });
    const first = page.locator('.video-item').first();
    await expect(first).toContainText('quoted');
    await page.keyboard.press('v');
    await expect(first).toHaveClass(/selected/);

    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Shift+L');
    await (await chooser).setFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ watchLaterSort: 'longest' })),
    });
    await expect(sort).toHaveValue('longest');
    await expect(first).toContainText('Café');
    await expect(page.locator('.video-item.selected')).toHaveCount(0);
    await page.keyboard.press('j');
    await expect(page.locator('.video-item.selected')).toHaveCount(0);
    await sort.selectOption('custom');
    await page.close();
  });

  test('organizer previews locally and saves only a valid, current plan', async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/dashboard.html`);
    const first = page.locator('.video-title').first();
    await expect(first).toContainText('quoted');
    await page.keyboard.press('Shift+O');
    const modal = page.getByRole('dialog', { name: 'Organize Watch Later' });
    const input = modal.getByLabel('Moves');
    const preview = modal.getByRole('button', { name: 'Preview' });
    const apply = modal.getByRole('button', { name: 'Apply order' });
    await expect(modal.getByRole('listitem')).toHaveCount(2);
    await expect(modal.getByRole('listitem').last()).toContainText('Café recordings');
    await input.pressSequentially('2 before 3');
    await preview.click();
    await expect(modal.getByRole('alert')).toContainText('outside');
    await expect(apply).toBeDisabled();
    await input.fill('2 before 1');
    await preview.click();
    await expect(modal.getByLabel('Preview queue')).toHaveText(/^2 .*Café/);
    await expect(first).toContainText('quoted');
    await input.fill('2 after 1');
    await expect(apply).toBeDisabled();
    await preview.click();
    await expect(modal).toContainText('No changes');
    await input.fill('2 before 1');
    await preview.click();
    await apply.click();
    await expect(modal).toContainText('Verified all 2 videos');
    await expect(apply).toBeDisabled();
    await expect(first).toHaveText('Café recordings');
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await page.close();
  });

  test('typing in the playlist name dialog cannot trigger list shortcuts', async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/dashboard.html`);
    await expect(page.locator('.video-item')).toHaveCount(2);
    await page.locator('#tab-playlists').click();
    await expect(page.locator('.playlist-title')).toHaveCount(1);
    await page.keyboard.press('Shift+R');
    const name = page.locator('#nutube-input-dialog-value');
    await expect(name).toHaveValue('A "playlist"');
    await page.keyboard.type('new mix / test');
    await expect(name).toHaveValue('new mix / test');
    await page.keyboard.press('Escape');
    await expect(name).toHaveCount(0);
    await page.close();
  });

  test('opens saved playlists and unsaves them through the real extension relay', async () => {
    const youtube = await context.newPage();
    const writes: object[] = [];
    await youtube.route('https://www.youtube.com/**', route => {
      const request = route.request();
      if (request.isNavigationRequest()) return route.fulfill({
        contentType: 'text/html', body: '<html lang="en"></html>', headers: { 'Set-Cookie': 'SAPISID=test; Secure' },
      });
      const endpoint = new URL(request.url()).pathname.replace('/youtubei/v1/', '');
      const body = request.postDataJSON() ?? {};
      delete body.context;
      if (endpoint !== 'browse') {
        writes.push({ endpoint, ...body });
        return route.fulfill({ json: writes.length === 1 ? { error: { code: 403 } } : {} });
      }
      if (body.browseId === 'FEplaylist_aggregation') return route.fulfill({ json: { contents: { richGridRenderer: { contents: [
        { playlistRenderer: { playlistId: 'mine', title: { simpleText: 'My list' } } },
        { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'more' } } } },
      ] } } } });
      if (body.continuation === 'more') return route.fulfill({ json: { onResponseReceivedActions: [
        { appendContinuationItemsAction: { continuationItems: [
          { lockupViewModel: { contentId: 'theirs', contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
            metadata: { lockupMetadataViewModel: { title: { content: 'Saved list' } } } } },
          { playlistRenderer: { playlistId: 'WL', title: { simpleText: 'Watch Later' } } },
          { playlistRenderer: { playlistId: 'LL', title: { simpleText: 'Liked videos' } } },
        ] } },
      ] } });
      if (body.browseId === 'VLtheirs') return route.fulfill({ json: {
        header: { playlistHeaderRenderer: { isEditable: false } },
        contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: {
          sectionListRenderer: { contents: [{ itemSectionRenderer: { targetId: 'theirs', contents: [
            { lockupViewModel: { contentId: 'episode', contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
              metadata: { lockupMetadataViewModel: { title: { content: 'Episode one' } } } } },
          ] } }] },
        } } }] } },
      } });
      return route.fulfill({ json: { header: { playlistHeaderRenderer: {
        isEditable: true, numVideosText: { simpleText: body.browseId === 'VLLL' ? '1,234' : '0' },
      } } } });
    });
    await youtube.goto('https://www.youtube.com/');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/dashboard.html?relay`);
    await expect(page.locator('#playlists-count')).toHaveText('4');
    await page.locator('#tab-playlists').click();
    await expect(page.locator('.playlist-browser-item').filter({ hasText: 'Liked videos' })
      .locator('.playlist-count')).toHaveText('1234 videos');
    const saved = page.locator('.playlist-title', { hasText: 'Saved list' });
    await expect(saved).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.playlist-browser-item.focused')).toContainText('Saved list');
    await page.keyboard.press('Enter');
    await expect(page.locator('.video-title')).toHaveText('Episode one');
    await page.keyboard.press('Delete');
    await expect(page.locator('.video-title')).toHaveText('Episode one');
    await page.keyboard.press('Escape');
    await saved.click();
    await expect(page.locator('.video-title')).toHaveText('Episode one');
    await page.keyboard.press('Escape');
    await saved.click({ button: 'right' });
    const menu = page.locator('#context-menu');
    await expect(menu).not.toContainText(/Delete|Rename/);
    await expect(page.locator('#shortcuts-list')).toContainText('Remove from Library');
    await menu.getByText('Remove from Library').click();
    await expect(page.locator('#confirm-title')).toHaveText('Remove from Library');
    await page.locator('#confirm-cancel').click();
    expect(writes).toEqual([]);
    await page.keyboard.press('Delete');
    await page.locator('#confirm-ok').click();
    await expect(page.getByText('Failed to remove playlist from library')).toBeVisible();
    await expect(saved).toBeVisible();
    await page.keyboard.press('Delete');
    await page.locator('#confirm-ok').click();
    await expect(page.locator('.playlist-title')).toHaveText(['My list', 'Watch Later', 'Liked videos']);
    await expect(page.locator('#playlists-count')).toHaveText('3');
    for (const title of ['Watch Later', 'Liked videos']) {
      await page.locator('.playlist-title', { hasText: title }).click({ button: 'right' });
      await expect(menu.locator('button')).toHaveText(['Open Playlist']);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Delete');
      await expect(page.locator('#confirm-modal')).toBeHidden();
    }
    await page.locator('.playlist-title', { hasText: 'My list' }).click({ button: 'right' });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Delete');
    await expect(page.locator('#confirm-title')).toHaveText('Delete Playlist');
    await page.locator('#confirm-ok').click();
    await expect(page.locator('#playlists-count')).toHaveText('2');
    expect(writes).toEqual([
      { endpoint: 'like/removelike', target: { playlistId: 'theirs' } },
      { endpoint: 'like/removelike', target: { playlistId: 'theirs' } },
      { endpoint: 'playlist/delete', playlistId: 'mine' },
    ]);
    await page.close();
    await youtube.close();
  });

  test('required extension files exist', async () => {
    const requiredFiles = [
      'manifest.json',
      'background.js',
      'content.js',
      'dashboard.html',
      'dashboard.js',
      'popup.html',
      'popup.js',
      'options.html',
      'options.js',
    ];

    for (const file of requiredFiles) {
      const filePath = path.join(EXTENSION_PATH, file);
      expect(fs.existsSync(filePath)).toBe(true);
    }
  });

  test('extension icons exist', async () => {
    const iconSizes = ['16', '48', '128'];
    const manifest = JSON.parse(
      fs.readFileSync(path.join(EXTENSION_PATH, 'manifest.json'), 'utf-8'),
    );

    // Check if icons are defined in manifest
    if (manifest.icons) {
      for (const size of iconSizes) {
        if (manifest.icons[size]) {
          const iconPath = path.join(EXTENSION_PATH, manifest.icons[size]);
          expect(fs.existsSync(iconPath)).toBe(true);
        }
      }
    }
  });

  test('background script initializes without errors', async () => {
    const serviceWorkers = context.serviceWorkers();
    const bgWorker = serviceWorkers.find((w) => w.url().includes(extensionId));

    expect(bgWorker).toBeDefined();

    // Check that service worker is running
    if (bgWorker) {
      // Service worker should be reachable
      const url = bgWorker.url();
      expect(url).toContain('background.js');
    }
  });

  test('content script structure is valid', async () => {
    const contentScriptPath = path.join(EXTENSION_PATH, 'content.js');
    const content = fs.readFileSync(contentScriptPath, 'utf-8');

    // Verify content script has expected structure
    expect(content).toContain('chrome.runtime.onMessage');
    expect(content).toContain('sendResponse');
  });

  test('keyboard search filters accents, reports no matches and clears with Escape', async () => {
    const dashboardUrl = `chrome-extension://${extensionId}/dashboard.html`;
    const page = await context.newPage();

    await page.goto(dashboardUrl);
    const rows = page.locator('.video-item');
    await expect(rows).toHaveCount(2);
    await page.keyboard.press('/');
    const search = page.getByRole('searchbox');
    await expect(search).toBeFocused();
    await search.fill('cafe');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('Café recordings');
    await search.fill('zzzzzz');
    await expect(page.getByText('No matches', { exact: false })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(rows).toHaveCount(2);
    await page.close();
  });

  test('side panel help fits a narrow viewport and restores keyboard focus', async () => {
    const page = await context.newPage();
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`chrome-extension://${extensionId}/dashboard.html?surface=sidepanel`);
    await expect(page.locator('.video-item')).toHaveCount(2);
    await expect(page.getByRole('combobox', { name: 'Sort Watch Later' })).toBeInViewport({ ratio: 1 });
    const help = page.getByRole('button', { name: 'Keyboard shortcuts' });
    await help.click({ timeout: 3000 });
    const dialog = page.getByRole('dialog', { name: /Keyboard Shortcuts/ });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.clientHeight <= innerHeight)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(help).toBeFocused();
    await page.close();
  });

  test('settings reject invalid key mappings and persist valid edits', async () => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    const keys = page.getByLabel('Key mapping', { exact: false });
    await expect(keys).toHaveValue(/delete/);
    await keys.fill('[]');
    await page.locator('#save').click();
    await expect(page.getByRole('status')).toContainText('JSON object');
    await keys.fill('{"refresh":";"}');
    await page.locator('#save').click();
    await expect(page.getByRole('status')).toContainText('Saved');
    await page.reload();
    await expect(keys).toHaveValue(/"refresh":";"/);
    await page.goto(`chrome-extension://${extensionId}/dashboard.html`);
    await expect(page.locator('[data-shortcut-action="refresh"] .key')).toHaveText(';');
    await page.keyboard.press('?');
    await expect(page.locator('#help-modal .shortcut').filter({ hasText: 'Refresh' }).locator('.key')).toHaveText(';');
    await page.close();
  });
});

test.describe('Extension Manifest Validation', () => {
  test('manifest has required fields', () => {
    const manifestPath = path.join(EXTENSION_PATH, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

    // Required fields for Manifest V3
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBeDefined();
    expect(manifest.version).toBeDefined();
  });

  test('manifest permissions are correctly scoped', () => {
    const manifestPath = path.join(EXTENSION_PATH, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

    // Check for expected permissions
    const permissions = manifest.permissions || [];
    const expectedPermissions = ['storage', 'tabs', 'scripting'];

    for (const perm of expectedPermissions) {
      expect(permissions).toContain(perm);
    }

    // Verify host permissions for YouTube
    const hostPermissions = manifest.host_permissions || [];
    const hasYouTubePermission = hostPermissions.some((p: string) => p.includes('youtube.com'));
    expect(hasYouTubePermission).toBe(true);
  });

  test('content script matches YouTube URLs', () => {
    const manifestPath = path.join(EXTENSION_PATH, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

    const contentScripts = manifest.content_scripts || [];
    expect(contentScripts.length).toBeGreaterThan(0);

    const youtubeScript = contentScripts.find((cs: any) =>
      cs.matches?.some((m: string) => m.includes('youtube.com')),
    );
    expect(youtubeScript).toBeDefined();
    expect(youtubeScript.js).toContain('content.js');
  });

  test('action/browser_action is configured', () => {
    const manifestPath = path.join(EXTENSION_PATH, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

    // Manifest V3 uses "action" instead of "browser_action"
    expect(manifest.action).toBeDefined();
  });

  test('service worker is configured', () => {
    const manifestPath = path.join(EXTENSION_PATH, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

    // Manifest V3 uses background.service_worker
    expect(manifest.background).toBeDefined();
    expect(manifest.background.service_worker).toBe('background.js');
  });
});
