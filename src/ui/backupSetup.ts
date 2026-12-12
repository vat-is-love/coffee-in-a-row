import { BACKUP_KEYS } from './backupData';
import { t } from './preferences';

const setupKey = 'coffee-backup-setup';

export function shouldOfferBackupSetup(): boolean {
  try {
    const setup = localStorage.getItem(setupKey);
    return setup === 'pending' || (setup === null && BACKUP_KEYS.every(key => localStorage.getItem(key) === null));
  } catch { return false; }
}

export function keepBackupSetupOpen(): void {
  if (!shouldOfferBackupSetup()) return;
  try { localStorage.setItem(setupKey, 'pending'); } catch { /* Storage is unavailable. */ }
}

export function finishBackupSetup(): void {
  try { localStorage.setItem(setupKey, 'done'); } catch { /* Storage is unavailable. */ }
}

export function backupSetupControls(languageControl: string, restore: string, create: string, status: string): string {
  return `<section class="backup-setup" aria-labelledby="backup-setup-title">
    <h2 id="backup-setup-title">${t('Set up a backup?')}</h2>
    ${languageControl}
    <p>${t('Use a backup from another device or save a new copy of your progress.')}</p>
    <div class="settings-actions game-menu-actions">
      ${restore}
      ${create}
      <button type="button" data-backup-skip>${t('Continue without a file')}</button>
    </div>
    ${status}
  </section>`;
}
