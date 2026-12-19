const DEFAULT_SETTINGS = {
  defaultTab: 'watchlater',
  operationConcurrency: 4,
  operationRetries: 2,
  fuzzyThreshold: 0.45,
  watchedThreshold: 70,
  keymap: {
    delete: 'x',
    move: 'm',
    refresh: 'r',
  },
};

function field(id) {
  const element = document.getElementById(id);
  if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement) return element;
  throw new Error(`Missing settings field: ${id}`);
}

function setStatus(message, error = false) {
  const status = document.getElementById('status');
  if (!status) return;
  status.textContent = message;
  status.classList.toggle('error', error);
}

function readForm() {
  const parsed = JSON.parse(field('keymap-json').value.trim() || '{}');
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    throw new Error('Key mapping must be a JSON object.');
  }
  if (Object.keys(parsed).some(action => !Object.hasOwn(DEFAULT_SETTINGS.keymap, action))) {
    throw new Error('Supported shortcut names are delete, move and refresh.');
  }
  const keymap = { ...DEFAULT_SETTINGS.keymap, ...parsed };
  const keys = Object.values(keymap);
  if (keys.some(key => typeof key !== 'string' || key.trim().length !== 1 || key.length !== 1)) {
    throw new Error('Each shortcut must be a single non-space character.');
  }
  if (new Set(keys.map(key => key.toLowerCase())).size !== keys.length) {
    throw new Error('Use a different key for each shortcut.');
  }
  return {
    defaultTab: field('default-tab').value,
    operationConcurrency: Number(field('operation-concurrency').value),
    operationRetries: Number(field('operation-retries').value),
    fuzzyThreshold: Number(field('fuzzy-threshold').value),
    watchedThreshold: Number(field('watched-threshold').value),
    keymap,
  };
}

function applyForm(settings) {
  field('default-tab').value = settings.defaultTab;
  field('operation-concurrency').value = String(settings.operationConcurrency);
  field('operation-retries').value = String(settings.operationRetries);
  field('fuzzy-threshold').value = String(settings.fuzzyThreshold);
  field('watched-threshold').value = String(settings.watchedThreshold);
  field('keymap-json').value = JSON.stringify(settings.keymap);
}

async function loadSettings() {
  const result = await chrome.storage.local.get(['nutubeSettings']);
  const settings = {
    ...DEFAULT_SETTINGS,
    ...(result.nutubeSettings || {}),
    keymap: {
      ...DEFAULT_SETTINGS.keymap,
      ...(result.nutubeSettings?.keymap || {}),
    },
  };
  applyForm(settings);
}

async function saveSettings(event) {
  event.preventDefault();
  let settings;
  try {
    settings = readForm();
  } catch (error) {
    setStatus(error instanceof SyntaxError ? 'Invalid JSON in key mapping.' : error.message, true);
    field('keymap-json').focus();
    return;
  }
  try {
    await chrome.storage.local.set({ nutubeSettings: settings });
    setStatus('Saved. Reload open dashboards to apply changes.');
  } catch {
    setStatus('Could not save settings. Try again.', true);
  }
}

async function resetDefaults() {
  await chrome.storage.local.set({ nutubeSettings: DEFAULT_SETTINGS });
  applyForm(DEFAULT_SETTINGS);
  setStatus('Defaults restored.');
}

document.getElementById('settings').addEventListener('submit', saveSettings);
document.getElementById('reset').addEventListener('click', () => {
  resetDefaults().catch(() => setStatus('Could not restore defaults. Try again.', true));
});

loadSettings().catch(() => setStatus('Failed to load settings.', true));
