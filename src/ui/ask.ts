/**
 * The app's own questions, in place of the browser's confirm() and prompt(). Those return at once
 * (false, null) without showing anything where the app runs in a sandboxed frame without
 * allow-modals, as the claude.ai artifact does, so Save as, Delete and Discard did nothing there.
 *
 * One question at a time: asking while one is open answers that one with Cancel first.
 */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let pending: ((answer: string | null) => void) | null = null;

function open(message: string, ok: string, danger: boolean, value: string | null): Promise<string | null> {
  pending?.(null);
  const box = $('askBox'), input = $<HTMLInputElement>('askInput'), okBtn = $<HTMLButtonElement>('askOk');
  $('askText').textContent = message;
  okBtn.textContent = ok;
  okBtn.classList.toggle('danger', danger);
  okBtn.classList.toggle('primary', !danger);
  input.hidden = value === null;
  input.value = value ?? '';
  box.hidden = false;
  if (value !== null) { input.focus(); input.select(); } else okBtn.focus();
  return new Promise((resolve) => {
    pending = (answer) => {
      pending = null;
      box.hidden = true;
      resolve(answer);
    };
  });
}

/** Wire the dialog once (index.html holds it). */
export function initAsk(): void {
  const box = $('askBox');
  $('askForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>('askInput');
    if (!input.hidden && !input.value.trim()) { input.focus(); return; } // a name is needed
    pending?.(input.hidden ? '' : input.value.trim());
  });
  $('askNo').addEventListener('click', () => pending?.(null));
  // Its keys stay in it (the editor's shortcuts and practice's Esc do not see them); Esc cancels.
  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); pending?.(null); }
  });
  // A tap beside the card cancels, as a tap on the notes closes a sheet.
  box.addEventListener('pointerdown', (e) => { if (e.target === box) pending?.(null); });
}

/** Yes or no. ok: the button that goes ahead ("Delete", "Discard"); danger colours it red. */
export async function askYes(message: string, ok: string, danger = false): Promise<boolean> {
  return (await open(message, ok, danger, null)) !== null;
}

/** A line of text (a name); null when cancelled. */
export function askText(message: string, value: string, ok: string): Promise<string | null> {
  return open(message, ok, false, value);
}
