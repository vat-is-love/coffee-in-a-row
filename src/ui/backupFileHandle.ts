export type BackupFileHandle = FileSystemFileHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
};

export function rememberedBackupFile(file?: BackupFileHandle | null): Promise<BackupFileHandle | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('coffee-backup', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction('files', file === undefined ? 'readonly' : 'readwrite');
      const store = transaction.objectStore('files');
      let handle: BackupFileHandle | undefined;
      transaction.oncomplete = () => { db.close(); resolve(handle); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
      try {
        if (file === undefined) {
          const read = store.get('backup');
          read.onsuccess = () => { handle = read.result; };
        } else if (file === null) store.delete('backup');
        else store.put(file, 'backup');
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    };
  });
}
