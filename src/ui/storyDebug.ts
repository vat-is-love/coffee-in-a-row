import { clearBoardGroupCount } from '../game/logic/clearBoard';
import { t } from './preferences';

export function storyDebugEnabled(): boolean {
  return new URLSearchParams(location.search).get('debug') === '1';
}

export function clearBoardDebugForm(
  board: Parameters<typeof clearBoardGroupCount>[0], initialCount: number, regenerate: (count: number) => void
) {
  const form = document.createElement('form');
  form.className = 'story-debug-controls';
  const label = document.createElement('label');
  const caption = document.createElement('span');
  const input = document.createElement('input');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.pattern = '[0-9]+';
  input.required = true;
  input.value = String(initialCount);
  const button = document.createElement('button');
  button.type = 'submit';
  const refresh = () => {
    caption.textContent = t('Groups');
    button.textContent = t('Regenerate');
    const range = `${board.tileTypes}–${Math.floor(board.rows * board.cols / 2)}`;
    input.title = range;
    input.setCustomValidity(clearBoardGroupCount(board, Number(input.value)) ? '' : `${t('Enter a group count in this range')} (${range}).`);
  };
  label.append(caption, input);
  form.append(label, button);
  form.addEventListener('input', () => {
    input.value = input.value.replace(/[^0-9]/g, '');
    refresh();
  });
  form.addEventListener('keydown', event => event.stopPropagation());
  form.addEventListener('keyup', event => event.stopPropagation());
  form.addEventListener('submit', event => {
    event.preventDefault();
    regenerate(Number(input.value));
  });
  refresh();
  document.getElementById('game-container')!.append(form);
  return { form, refresh };
}
