import { arrange, entryIds, moveLimit, planMoves } from './order';
import type { Video } from './parsers';
import { element } from './rows';
import type { MessageType } from './types';

type Request = (message: MessageType) => Promise<{ success: boolean; data: Video[]; error?: string }>;

export async function openOrganizer(request: Request, update: (videos: Video[]) => void) {
  if (document.querySelector('#organizer')) return;
  const dialog = element('dialog', 'modal');
  dialog.id = 'organizer';
  dialog.setAttribute('aria-label', 'Organize Watch Later');
  const title = element('h2', '', 'Organize Watch Later');
  const status = element('p', 'input-hint', 'Reading the full queue…');
  status.setAttribute('role', 'status');
  const list = element('div', 'queue');
  list.setAttribute('role', 'list');
  list.tabIndex = 0;
  list.setAttribute('aria-label', 'Original queue');
  const input = element('textarea', 'search-input');
  input.rows = 3;
  input.placeholder = '8 9 before 2\n4 after 6';
  input.setAttribute('aria-label', 'Moves');
  input.spellcheck = false;
  const help = element('p', 'input-hint',
    'Use original row numbers. Enter one move per line. Group rows going to the same place and leave destination rows in place.');
  const close = element('button', 'btn-cancel', 'Close');
  const preview = element('button', 'btn-cancel', 'Preview');
  const apply = element('button', 'btn-confirm', 'Apply order');
  const controls = element('div', 'confirm-buttons', close, preview, apply);
  dialog.append(title, status, list, help, input, controls);
  apply.disabled = preview.disabled = input.disabled = true;
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.addEventListener('cancel', e => { if (close.disabled) e.preventDefault(); });
  close.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();

  function fail(error: unknown) {
    status.textContent = error instanceof Error ? error.message : String(error);
    status.setAttribute('role', 'alert');
  }

  try {
    const response = await request({ type: 'GET_ORDER' });
    if (!dialog.open) return;
    if (!response?.success) throw new Error(response?.error || 'Could not load Watch Later.');
    const original = entryIds(response.data);
    const rows = new Map(response.data.map((video, i) => [original[i], {
      number: i + 1, text: JSON.stringify([video.title, video.channel]),
    }]));
    const { organizedEntries } = await chrome.storage.local.get('organizedEntries');
    const previous = new Set<string>(organizedEntries ?? []);
    const labels = (ids: string[], mode: 'Original' | 'Preview' | 'Saved') => {
      list.setAttribute('aria-label', mode + ' queue');
      list.replaceChildren(...ids.map((id, index) => {
        const row = rows.get(id)!;
        const added = mode === 'Original' && previous.size && !previous.has(id) ? 'NEW ' : '';
        const number = mode === 'Preview' ? row.number : index + 1;
        const item = element('div', 'queue-row', `${number} ${added}${row.text}`);
        item.setAttribute('role', 'listitem');
        return item;
      }));
      list.scrollTop = 0;
    };
    const reset = () => {
      apply.disabled = true;
      status.setAttribute('role', 'status');
      status.textContent = `${original.length} videos in saved order. Filters and dashboard sorting are ignored.`;
      labels(original, 'Original');
    };
    reset();
    preview.disabled = input.disabled = original.length < 2;
    input.oninput = () => {
      if (!apply.disabled || status.getAttribute('role') === 'alert') reset();
    };
    let target: string[] = [];
    preview.onclick = () => {
      reset();
      try {
        target = arrange(original, input.value);
        const actions = planMoves(original, target);
        if (actions.length > moveLimit) throw new Error(`Limit each plan to ${moveLimit} moves.`);
        if (actions.length === 0) {
          status.textContent = 'Already in this order. No changes to save.';
          return;
        }
        labels(target, 'Preview');
        status.textContent = `Preview · ${original.length} videos · ${actions.length} moves · 1 edit request. Numbers show original positions.`;
        apply.disabled = false;
      } catch (error) {
        fail(error);
      }
    };
    apply.onclick = async () => {
      if (apply.disabled) return;
      close.disabled = input.disabled = preview.disabled = apply.disabled = true;
      status.textContent = 'Checking the queue, saving and verifying…';
      try {
        const saved = await request({ type: 'SAVE_ORDER', original, target });
        if (!saved?.success) throw new Error(saved?.error || 'Missing edit response.');
        update(saved.data);
        labels(target, 'Saved');
        status.textContent = `Verified all ${target.length} videos in saved order.`;
        await chrome.storage.local.set({ organizedEntries: target }).catch(() => {
          status.textContent += ' New video markers unavailable next time.';
        });
      } catch (error) {
        fail(`Save not verified. ${error instanceof Error ? error.message : error}`);
      } finally {
        close.disabled = false;
        close.focus();
      }
    };
    input.focus();
  } catch (error) {
    fail(error);
  }
}
