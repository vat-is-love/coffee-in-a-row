import { createBackup, parseBackup, restoreBackup } from './backupData';
import { t } from './preferences';
import { rememberedBackupFile, type BackupFileHandle } from './backupFileHandle';
import { finishBackupSetup } from './backupSetup';

const filename = 'coffee-match-backup.json';
const picker = () => (window as Window & {
  showSaveFilePicker?: (options: { suggestedName: string }) => Promise<BackupFileHandle>;
}).showSaveFilePicker;
const openPicker = () => (window as Window & {
  showOpenFilePicker?: (options: { multiple: boolean; types: { accept: Record<string, string[]> }[] }) => Promise<BackupFileHandle[]>;
}).showOpenFilePicker;
const writePermission = { mode: 'readwrite' } as const;
let file: BackupFileHandle | undefined;
let remembered: BackupFileHandle | undefined;
let loading: Promise<void> | undefined;
let selecting = false;
let pending = false;
let writing: Promise<void> | undefined;
let savedAt: number | undefined;
let message = '';

export function refreshBrowserBackup(): void {
  document.querySelectorAll<HTMLInputElement>('[data-browser-backup-enabled]').forEach(checkbox => {
    checkbox.checked = selecting || !!file || !!remembered;
    checkbox.disabled = !!loading || selecting || (!!writing && !file);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-browser-backup-reconnect]').forEach(button => {
    button.hidden = !remembered || !!file;
    button.disabled = selecting;
  });
  document.querySelectorAll('[data-browser-backup-status]').forEach(status => {
    const lastBackup = savedAt ? `${t('Last backup')}: ${new Date(savedAt).toLocaleString()}` : '';
    status.textContent = [lastBackup, message && t(message)].filter(Boolean).join(' · ');
  });
}

export function loadRememberedBackup(): void {
  if (!picker()) return;
  loading = rememberedBackupFile().then(async handle => {
    remembered = handle;
    if (handle && await handle.queryPermission(writePermission) === 'granted') file = handle;
  }).catch(() => {}).finally(() => { loading = undefined; refreshBrowserBackup(); });
}

async function remember(handle: BackupFileHandle | null): Promise<void> {
  remembered = handle ?? undefined;
  try { await rememberedBackupFile(handle); } catch {
    if (handle) message = 'The backup file could not be remembered. Reconnect it after reopening the game.';
  }
}

async function reconnect(): Promise<void> {
  if (selecting || !remembered) return;
  selecting = true;
  message = '';
  refreshBrowserBackup();
  try {
    if (await remembered.requestPermission(writePermission) === 'granted') {
      file = remembered;
      await save();
    }
  } catch {
    message = 'Could not update the backup file. Enable autosave again or download a copy.';
  } finally {
    selecting = false;
    refreshBrowserBackup();
  }
}

function save(): Promise<void> | undefined {
  if (!file) return;
  pending = true;
  writing ??= writePending().finally(() => {
    writing = undefined;
    refreshBrowserBackup();
  });
  return writing;
}

async function writePending(): Promise<void> {
  while (file && pending) {
    pending = false;
    try {
      const backup = createBackup(localStorage);
      const stream = await file.createWritable();
      try {
        await stream.write(JSON.stringify(backup));
        await stream.close();
      } catch (error) {
        await stream.abort().catch(() => {});
        throw error;
      }
      savedAt = backup.savedAt;
      message = '';
      refreshBrowserBackup();
    } catch {
      file = undefined;
      message = 'Could not update the backup file. Enable autosave again or download a copy.';
    }
  }
}

async function toggle(checked: boolean): Promise<boolean | void> {
  if (!checked) {
    file = undefined;
    pending = false;
    message = '';
    loading = remember(null);
    refreshBrowserBackup();
    await loading;
    loading = undefined;
    refreshBrowserBackup();
    return;
  }
  const choose = picker();
  if (!choose || loading || selecting || writing) return;
  selecting = true;
  message = '';
  refreshBrowserBackup();
  try {
    const chosen = await choose.call(window, { suggestedName: filename });
    if ((await chosen.getFile()).size && !window.confirm(t('Overwrite the selected file with your current progress?'))) return;
    file = chosen;
    savedAt = undefined;
    await save();
    if (!file) return false;
    await remember(chosen);
    finishBackupSetup();
    return true;
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      message = 'Could not update the backup file. Enable autosave again or download a copy.';
    }
  } finally {
    selecting = false;
    refreshBrowserBackup();
  }
}

function download(): boolean {
  try {
    const backup = createBackup(localStorage);
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    finishBackupSetup();
    return true;
  } catch {
    message = 'Could not download a backup.';
    refreshBrowserBackup();
    return false;
  }
}

async function restore(input: HTMLInputElement): Promise<void> {
  const selected = input.files?.[0];
  input.value = '';
  if (!selected) return;
  await restoreFile(selected);
}

async function restoreFile(selected: File, handle?: BackupFileHandle): Promise<void> {
  if (selected.size > 4 * 1024 * 1024) throw Error('Backup too large');
  const backup = parseBackup(await selected.text());
  if (!window.confirm(t('Replace story progress and settings with this copy? Records will be merged and the game will restart.'))) return;
  restoreBackup(localStorage, backup);
  finishBackupSetup();
  if (handle && picker()) {
    file = undefined;
    pending = false;
    await writing;
    // The read picker can grant write access through an additional browser prompt.
    try { await handle.requestPermission(writePermission); } catch { /* Settings can reconnect the file. */ }
    await remember(handle);
  } else {
    await save();
  }
  window.location.reload();
}

async function openBackup(container: HTMLElement): Promise<void> {
  if (loading || selecting) return;
  const choose = openPicker();
  if (!choose) {
    container.querySelector<HTMLInputElement>('[data-browser-backup-file]')?.click();
    return;
  }
  selecting = true;
  message = '';
  refreshBrowserBackup();
  try {
    const [handle] = await choose.call(window, { multiple: false, types: [{ accept: { 'application/json': ['.json'] } }] });
    if (handle) await restoreFile(await handle.getFile(), handle);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) reportRestoreError();
  } finally {
    selecting = false;
    refreshBrowserBackup();
  }
}

function reportRestoreError(): void {
  message = 'Could not restore progress from this file.';
  refreshBrowserBackup();
}

export function browserBackupSetupButtons(): [string, string, string] {
  return [
    `<button type="button" data-browser-backup-import>${t('Restore from file')}</button>`,
    picker() ? `<button type="button" data-browser-backup-create>${t('Create a backup file')}</button>`
      : `<button type="button" data-browser-backup-download>${t('Download a copy')}</button>`,
    `<input type="file" accept=".json,application/json" data-browser-backup-file hidden>
    <p data-browser-backup-status role="status"></p>`
  ];
}

export function browserBackupControls(): string {
  const [restoreButton, , fileInput] = browserBackupSetupButtons();
  return `<fieldset><legend>${t('Local backup')}</legend>
    ${picker() ? `<label class="mode-option"><input type="checkbox" data-browser-backup-enabled><span><strong>${t('Save progress to a file')}</strong></span></label>
    <p>${t('The game updates the selected file as you play. Reconnect it if the browser asks for access again.')}</p>`
    : `<p>${t('This browser supports manual backups. Download a copy before closing a private window.')}</p>`}
    ${picker() && openPicker() ? `<button type="button" data-browser-backup-open>${t('Open and connect a save file')}</button>` : ''}
    <button type="button" data-browser-backup-reconnect hidden>${t('Reconnect save file')}</button>
    <button type="button" data-browser-backup-download>${t('Download a copy')}</button>
    ${restoreButton}${fileInput}</fieldset>`;
}

export function installBrowserBackup(container: HTMLElement, onSetupFinished?: () => void): void {
  container.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-browser-backup-download]') && download()) onSetupFinished?.();
    if (event.target.closest('[data-browser-backup-create]')) void toggle(true).then(done => { if (done) onSetupFinished?.(); });
    if (event.target.closest('[data-browser-backup-reconnect]')) void reconnect();
    if (event.target.closest('[data-browser-backup-open]')) void openBackup(container);
    if (event.target.closest('[data-browser-backup-import]')) {
      if (onSetupFinished) void openBackup(container);
      else container.querySelector<HTMLInputElement>('[data-browser-backup-file]')?.click();
    }
  });
  container.addEventListener('change', event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.matches('[data-browser-backup-enabled]')) void toggle(input.checked);
    if (input.matches('[data-browser-backup-file]')) void restore(input).catch(reportRestoreError);
  });
}

window.addEventListener('coffee-data-changed', () => { void save(); });
