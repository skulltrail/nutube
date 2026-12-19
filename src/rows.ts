import type { Video } from './parsers';

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

export function thumbnail(className: string, url: string): HTMLImageElement {
  const image = element('img', className);
  image.alt = '';
  image.loading = 'lazy';
  if (url) image.src = fixUrl(url);
  return image;
}

export function fixUrl(url: string): string {
  return url?.startsWith('//') ? `https:${url}` : url;
}

export function shortcutRow(shortcut: { keys: string[]; desc: string; action?: string }): HTMLElement {
  const row = shortcut.action ? element('button', 'shortcut shortcut-action') : element('div', 'shortcut');
  if (shortcut.action && row instanceof HTMLButtonElement) {
    row.type = 'button';
    row.dataset.shortcutAction = shortcut.action;
    row.title = shortcut.desc;
  }
  for (const key of shortcut.keys) row.append(element('span', 'key', key));
  row.append(element('span', 'shortcut-desc', shortcut.desc));
  return row;
}

interface VideoState {
  selected: boolean;
  focused: boolean;
  watched: boolean;
  unavailable: boolean;
  inWatchLater: boolean;
  annotated: boolean;
  progress: number;
  publishedAt: string;
}

export function videoRow(video: Video, index: number, state: VideoState): HTMLDivElement {
  const preview = element('div', 'thumbnail-wrapper', video.thumbnail
    ? thumbnail('video-thumbnail', video.thumbnail)
    : element('div', 'video-thumbnail video-thumbnail-fallback', 'Unavailable'));
  if (state.progress > 0) {
    const progress = element('div', 'video-progress');
    progress.style.width = `${state.progress}%`;
    preview.append(progress);
  }
  const title = element('div', 'video-title', video.title);
  title.title = video.title;
  const description = state.publishedAt ? `${video.channel} · ${state.publishedAt}` : video.channel;
  const meta = element('div', 'video-meta');
  if (state.unavailable) meta.append(element('span', 'unavailable-indicator', 'Unavailable'));
  if (state.inWatchLater) {
    const saved = element('span', 'wl-check', '✓');
    saved.title = 'In Watch Later';
    meta.append(saved);
  }
  if (state.annotated) {
    const note = element('span', 'wl-check', 'Note');
    note.title = 'Annotated';
    meta.append(note);
  }
  meta.append(element('span', 'video-duration', video.duration || '--:--'));
  const row = element('div', 'video-item',
    element('span', 'video-index', String(index + 1)), preview,
    element('div', 'video-info', title, element('div', 'video-channel', description)), meta);
  row.dataset.index = String(index);
  row.dataset.videoId = video.id;
  row.classList.toggle('selected', state.selected);
  row.classList.toggle('focused', state.focused);
  row.classList.toggle('fully-watched', state.watched);
  row.classList.toggle('unavailable', state.unavailable);
  return row;
}
