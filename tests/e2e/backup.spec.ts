import { test, expect } from '@playwright/test';
import { chooseCompetitive } from './menu';

// Emulates only the native protocol; SAF/grants/file durability need a real Android device.
async function bridge(page: import('@playwright/test').Page, candidates: string[] = [], contents?: string, enabled = false) {
  await page.addInitScript(({ candidates, contents, enabled }) => {
    Object.defineProperty(navigator, 'userAgent', { value: navigator.userAgent + ' CoffeeBackup/2 CoffeeBackupFile/1 CoffeeAPK/1.0.99' });
    let active = enabled;
    let last = 0;
    const calls: { action: string; data?: string }[] = [];
    (window as unknown as { backupCalls: typeof calls }).backupCalls = calls;
    window.prompt = (message, raw) => {
      if (message !== 'coffee-backup') return null;
      const req = JSON.parse(raw!);
      calls.push(req);
      let reply = {};
      if (req.action === 'status') reply = { folder: active ? 'Documents/CoffeeMatch' : '', savedAt: last, enabled: active };
      if (req.action === 'enable') reply = { candidates };
      if (req.action === 'import') reply = contents === undefined ? { cancelled: true } : { contents };
      if (req.action === 'activate') active = true;
      if (req.action === 'disable') active = false;
      if (req.action === 'write') last = JSON.parse(req.data).savedAt;
      setTimeout(() => window.dispatchEvent(new CustomEvent('coffee-backup-result', { detail: { id: req.id, reply } })), 0);
      return 'accepted';
    };
  }, { candidates, contents, enabled });
}

test('setup works on first launch and changes automatically save records and settings', { tag: '@backup' }, async ({ page }) => {
  await bridge(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('checkbox', { name: 'Save progress after uninstall' }).check();
  await expect(page.locator('.menu-screen [data-backup-status]')).toContainText('Last backup');
  await page.getByRole('button', { name: 'Back' }).click();
  await chooseCompetitive(page, /Falling pieces/);
  await page.waitForFunction(() => (window as any).__GAME__.scene.isActive('FallingScene'));
  await page.waitForFunction(() => (window as any).backupCalls.some((r: any) => r.action === 'write' && JSON.parse(r.data).data['coffee-preferences']));
  await page.evaluate(() => {
    const scene = (window as any).__GAME__.scene.getScene('FallingScene');
    scene.state.grid = Array.from({ length: 8 }, () => Array(8).fill(0));
    scene.dropRow();
  });
  await page.waitForFunction(() => (window as any).backupCalls.some((r: any) => r.action === 'write' && JSON.parse(r.data).data['coffee-falling-records']));
});

test('first launch restores a valid previous generation if main is damaged', { tag: '@backup' }, async ({ page }) => {
  const records = [{ score: 123, rows: 2, playedAt: 1000 }];
  await bridge(page, ['broken', JSON.stringify({ format: 'coffee-match-backup', version: 1, savedAt: 1000, data: {
    'coffee-preferences': JSON.stringify({ language: 'ru', vibration: false, mode: 'falling', version: 1 }),
    'coffee-falling-records': JSON.stringify(records)
  } })]);
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('checkbox', { name: 'Save progress after uninstall' }).check();
  await expect(page.getByRole('button', { name: 'Соревновательный режим' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-falling-records')!))).toEqual(records);
});

test('invalid copies do not activate or overwrite backup', { tag: '@backup' }, async ({ page }) => {
  await bridge(page, ['broken']);
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  const checkbox = page.getByRole('checkbox', { name: 'Save progress after uninstall' });
  const status = page.locator('.menu-screen [data-backup-status]');
  await expect(status).toHaveText('Backup is not configured.');
  await checkbox.click();
  await expect(status).toContainText('Could not enable');
  await expect(checkbox).not.toBeChecked();
  expect(await page.evaluate(() => (window as any).backupCalls.some((r: any) => ['activate', 'write'].includes(r.action)))).toBe(false);
});

test('browser autosave updates the selected file and stops when disabled', { tag: '@backup' }, async ({ page }) => {
  await page.addInitScript(() => {
    const writes: string[] = [];
    Object.assign(window, {
      writes,
      showSaveFilePicker: async () => ({
        getFile: async () => new File([], 'coffee-match-backup.json'),
        createWritable: async () => ({
          write: async (data: string) => { writes.push(data); },
          close: async () => {}
        })
      })
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  const autosave = page.getByRole('checkbox', { name: 'Save progress to a file' });
  await autosave.check();
  await expect(page.locator('[data-browser-backup-status]')).toContainText('Last backup');
  await page.getByRole('checkbox', { name: /Vibration/ }).uncheck();
  await expect.poll(() => page.evaluate(() => {
    const writes = (window as unknown as { writes: string[] }).writes;
    return JSON.parse(JSON.parse(writes.at(-1)!).data['coffee-preferences']).vibration;
  })).toBe(false);
  await autosave.uncheck();
  await page.getByRole('checkbox', { name: /Vibration/ }).check();
  expect(await page.evaluate(() => (window as unknown as { writes: string[] }).writes.length)).toBe(2);
});

test('browser backup restores story progress and records after site data is cleared', { tag: '@backup' }, async ({ page }) => {
  await page.goto('/');
  const records = [{ score: 123, rows: 2, playedAt: 1000 }];
  await page.evaluate(records => {
    localStorage.setItem('coffee-preferences', JSON.stringify({ language: 'en', vibration: true, shadySoulsCheckpoint: 4 }));
    localStorage.setItem('coffee-falling-records', JSON.stringify(records));
  }, records);
  await page.getByRole('button', { name: 'Settings' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download a copy' }).click()
  ]);
  const file = (await download.path())!;
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  const input = page.locator('[data-browser-backup-file]');
  await input.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(page.locator('[data-browser-backup-status]')).toContainText('Could not restore');
  page.once('dialog', dialog => dialog.accept());
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Restore from file' }).click()
  ]);
  await chooser.setFiles(file);
  await expect(page.getByRole('button', { name: 'Competitive mode' })).toBeVisible();
  const restored = await page.evaluate(() => ({
    checkpoint: JSON.parse(localStorage.getItem('coffee-preferences')!).shadySoulsCheckpoint,
    records: JSON.parse(localStorage.getItem('coffee-falling-records')!)
  }));
  expect(restored).toEqual({ checkpoint: 4, records });
});

test('the first-launch offer is dismissible and existing profiles keep their settings', { tag: '@backup' }, async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Set up a backup?' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue without a file' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Coffee Match' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Set up a backup?' })).toHaveCount(0);
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('coffee-preferences', JSON.stringify({ language: 'ru', vibration: false }));
  });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Настройки' })).toBeVisible();
  await expect(page.locator('.backup-setup')).toHaveCount(0);
  await page.getByRole('button', { name: 'Настройки' }).click();
  await expect(page.getByRole('button', { name: 'Восстановить из файла' })).toBeVisible();
});

test('first launch can restore from the mobile file picker after rejecting an invalid file', { tag: '@backup' }, async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, 'showOpenFilePicker', { value: undefined }); });
  await page.goto('/');
  const restore = page.getByRole('button', { name: 'Restore from file' });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), restore.click()]);
  await chooser.setFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(page.getByRole('status').filter({ hasText: 'Could not restore' })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  const [retry] = await Promise.all([page.waitForEvent('filechooser'), restore.click()]);
  await retry.setFiles({
    name: 'backup.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'coffee-match-backup', version: 1, savedAt: 1, data: {
      'coffee-preferences': JSON.stringify({ language: 'ru', vibration: false, shadySoulsCheckpoint: 4 })
    } }))
  });
  await expect(page.getByRole('button', { name: 'Настройки' })).toBeVisible();
  await expect(page.locator('.backup-setup')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-preferences')!).shadySoulsCheckpoint)).toBe(4);
});

test('first launch can restore an Android document without enabling folder backup', { tag: '@backup' }, async ({ page }) => {
  await bridge(page, [], JSON.stringify({ format: 'coffee-match-backup', version: 1, savedAt: 1, data: {
    'coffee-preferences': JSON.stringify({ language: 'ru', vibration: false, shadySoulsCheckpoint: 4 })
  } }));
  await page.goto('/');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Restore from file' }).click();
  await expect(page.getByRole('button', { name: 'Настройки' })).toBeVisible();
  await expect(page.locator('.backup-setup')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-preferences')!).shadySoulsCheckpoint)).toBe(4);
  await page.getByRole('button', { name: 'Настройки' }).click();
  await expect(page.locator('[data-backup-enabled]')).not.toBeChecked();
});

test('a writable backup remains attached after reloading and can be disconnected', { tag: '@backup' }, async ({ page }) => {
  // Use a structured-cloneable file handle while replacing the OS picker.
  await page.addInitScript(() => {
    Object.assign(window, {
      showSaveFilePicker: async () =>
        (await navigator.storage.getDirectory()).getFileHandle('backup.json', { create: true }),
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Create a backup file' }).click();
  await expect(page.locator('.backup-setup')).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  const autosave = page.getByRole('checkbox', { name: 'Save progress to a file' });
  await expect(autosave).toBeChecked();
  await page.getByRole('checkbox', { name: /Vibration/ }).uncheck();
  await expect.poll(() => page.evaluate(async () => {
    const directory = await navigator.storage.getDirectory();
    const file = await (await directory.getFileHandle('backup.json')).getFile();
    const saved = JSON.parse(await file.text()).data['coffee-preferences'];
    return saved ? JSON.parse(saved).vibration : undefined;
  })).toBe(false);
  await autosave.uncheck();
  await expect(autosave).toBeEnabled();
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(autosave).toBeEnabled();
  await expect(autosave).not.toBeChecked();
});

test('opening an existing writable backup restores first and attaches it for later saves', { tag: '@backup' }, async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      showSaveFilePicker: () => { throw new Error('unexpected save picker'); },
      showOpenFilePicker: async () => {
        const directory = await navigator.storage.getDirectory();
        const file = await directory.getFileHandle('existing.json', { create: true });
        const stream = await file.createWritable();
        await stream.write(JSON.stringify({ format: 'coffee-match-backup', version: 1, savedAt: 1, data: {
          'coffee-preferences': JSON.stringify({ language: 'en', vibration: true, shadySoulsCheckpoint: 4 })
        } }));
        await stream.close();
        return [file];
      },
    });
  });
  await page.goto('/');
  page.once('dialog', dialog => dialog.accept());
  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Restore from file' }).click();
  await reloaded;
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('checkbox', { name: 'Save progress to a file' })).toBeChecked();
  expect(await page.evaluate(async () => {
    const directory = await navigator.storage.getDirectory();
    const file = await (await directory.getFileHandle('existing.json')).getFile();
    return JSON.parse(await file.text()).savedAt;
  })).toBe(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('coffee-preferences')!).shadySoulsCheckpoint)).toBe(4);
});

test('an existing Android backup stays enabled without showing the offer', { tag: '@backup' }, async ({ page }) => {
  await bridge(page, [], undefined, true);
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('checkbox', { name: 'Save progress after uninstall' })).toBeChecked();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('button', { name: 'Continue without a file' })).toHaveCount(0);
});

test('changing language keeps first-launch backup setup available until the player dismisses it', { tag: '@backup' }, async ({ page }) => {
  await page.goto('/');
  let language = page.getByRole('combobox', { name: 'Language / Язык' });
  await language.selectOption('ru');
  await expect(page.getByRole('heading', { name: 'Настроить резервное сохранение?' })).toBeVisible();
  await expect(language).toBeFocused();
  await expect(page.getByRole('button', { name: 'Восстановить из файла' })).toBeVisible();

  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByRole('combobox', { name: 'Язык' }).selectOption('en');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Set up a backup?' })).toBeVisible();
  await page.reload();
  language = page.getByRole('combobox', { name: 'Language / Язык' });
  await expect(language).toHaveValue('en');
  await page.getByRole('button', { name: 'Continue without a file' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Coffee Match' })).toBeVisible();
  await expect(language).toHaveCount(0);
});
