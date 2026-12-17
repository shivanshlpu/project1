const QUEUE_STORAGE_KEY = '@ahtri_offline_queue_v1';
const TASKS_CACHE_KEY = '@ahtri_offline_tasks_cache_v1';
const DOCTORS_CACHE_KEY = '@ahtri_offline_doctors_cache_v1';
const LAST_SYNC_KEY = '@ahtri_offline_last_sync_v1';

function getAsyncStorage(): any | null {
  try {
    if (typeof process !== 'undefined' && process.env?.JEST_WORKER_ID) {
      return null;
    }
    const mod = require('@react-native-async-storage/async-storage');
    return mod?.default || mod || null;
  } catch {
    return null;
  }
}

function generateUUID(): string {
  try {
    const g: any = typeof globalThis !== 'undefined' ? globalThis : {};
    if (g.crypto && typeof g.crypto.randomUUID === 'function') {
      return g.crypto.randomUUID();
    }
  } catch {}
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface QueuedDraft {
  id: string;
  table_name: 'visit_drafts' | 'dcr_drafts' | 'expense_drafts';
  payload: any;
  created_at: string;
  synced: boolean;
}

class LocalOfflineQueue {
  private queue: QueuedDraft[] = [];
  private hydrated = false;
  private hydratePromise: Promise<void> | null = null;

  public cachedTasks: any[] = [];
  public cachedDoctors: any[] = [];
  public lastSyncTimestamp: string | null = null;

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    if (this.hydratePromise) return this.hydratePromise;

    this.hydratePromise = (async () => {
      const storage = getAsyncStorage();
      if (!storage) {
        this.hydrated = true;
        return;
      }
      try {
        const [rawQueue, rawTasks, rawDoctors, rawLastSync] = await Promise.all([
          storage.getItem(QUEUE_STORAGE_KEY),
          storage.getItem(TASKS_CACHE_KEY),
          storage.getItem(DOCTORS_CACHE_KEY),
          storage.getItem(LAST_SYNC_KEY),
        ]);
        if (rawQueue) {
          const parsed = JSON.parse(rawQueue);
          if (Array.isArray(parsed)) {
            const existingIds = new Set(this.queue.map((d) => d.id));
            this.queue = [...parsed.filter((d) => d && !existingIds.has(d.id)), ...this.queue];
          }
        }
        if (rawTasks && this.cachedTasks.length === 0) {
          const parsed = JSON.parse(rawTasks);
          if (Array.isArray(parsed)) this.cachedTasks = parsed;
        }
        if (rawDoctors && this.cachedDoctors.length === 0) {
          const parsed = JSON.parse(rawDoctors);
          if (Array.isArray(parsed)) this.cachedDoctors = parsed;
        }
        if (rawLastSync && !this.lastSyncTimestamp) {
          this.lastSyncTimestamp = rawLastSync;
        }
      } catch (err) {
        console.warn('[OfflineQueue] Failed to hydrate persisted state:', err);
      } finally {
        this.hydrated = true;
      }
    })();

    return this.hydratePromise;
  }

  private async persistQueue(): Promise<void> {
    const storage = getAsyncStorage();
    if (!storage) return;
    try {
      await storage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(this.queue));
    } catch (err) {
      console.warn('[OfflineQueue] Failed to persist queue:', err);
    }
  }

  async setCachedTasks(tasks: any[]): Promise<void> {
    this.cachedTasks = Array.isArray(tasks) ? tasks : [];
    const storage = getAsyncStorage();
    if (!storage) return;
    try {
      await storage.setItem(TASKS_CACHE_KEY, JSON.stringify(this.cachedTasks));
    } catch {}
  }

  async setCachedDoctors(doctors: any[]): Promise<void> {
    this.cachedDoctors = Array.isArray(doctors) ? doctors : [];
    const storage = getAsyncStorage();
    if (!storage) return;
    try {
      await storage.setItem(DOCTORS_CACHE_KEY, JSON.stringify(this.cachedDoctors));
    } catch {}
  }

  async setLastSyncTimestamp(ts: string | null): Promise<void> {
    this.lastSyncTimestamp = ts;
    const storage = getAsyncStorage();
    if (!storage) return;
    try {
      if (ts) {
        await storage.setItem(LAST_SYNC_KEY, ts);
      } else {
        await storage.removeItem(LAST_SYNC_KEY);
      }
    } catch {}
  }

  async enqueueDraft(
    tableName: 'visit_drafts' | 'dcr_drafts' | 'expense_drafts',
    payload: any,
  ): Promise<QueuedDraft> {
    await this.hydrate();
    const draftId = payload.id || `offline-${generateUUID()}`;
    const draft: QueuedDraft = {
      id: draftId,
      table_name: tableName,
      payload: { ...payload, id: draftId },
      created_at: new Date().toISOString(),
      synced: false,
    };

    this.queue.push(draft);
    await this.persistQueue();
    return draft;
  }

  getUnsyncedDrafts() {
    return this.queue.filter((d) => !d.synced);
  }

  markDraftsAsSynced(syncedIds: string[]) {
    let changed = false;
    for (const draft of this.queue) {
      if (syncedIds.includes(draft.id) && !draft.synced) {
        draft.synced = true;
        changed = true;
      }
    }
    if (changed) {
      void this.persistQueue();
    }
  }

  clearSyncedDrafts() {
    this.queue = this.queue.filter((d) => !d.synced);
    void this.persistQueue();
  }

  getAllDrafts() {
    return this.queue;
  }
}

export const sqliteQueue = new LocalOfflineQueue();
