import type {
  Config,
  HistoryEntry,
  IConfigRepository,
  IHistoryRepository,
} from '../../domain/types.js';
import {
  DEFAULT_CONFIG,
  STORAGE_KEYS,
  MAX_HISTORY_ENTRIES,
} from '../../domain/types.js';

/**
 * Migrate a stored config (possibly legacy / partial) into a complete Config.
 * Fields are only filled in when *missing*: an empty string is a deliberate
 * user choice (e.g. "" disables a trigger) and an empty siteMappings array
 * means the user removed all mappings, so neither may be reset to defaults.
 */
export function normalizeStoredConfig(stored: Partial<Config>): Config {
  const migrated: Partial<Config> = { ...stored };

  // Migrate T1 from legacy single-translation fields
  if (migrated.targetLanguageT1 === undefined && migrated.targetLanguage) {
    migrated.targetLanguageT1 = migrated.targetLanguage;
  }
  if (migrated.triggerTranslateT1 === undefined && migrated.triggerTranslate !== undefined) {
    migrated.triggerTranslateT1 = migrated.triggerTranslate;
  }

  return {
    ...DEFAULT_CONFIG,
    ...migrated,
    // A language must always be set; fall back when missing or blank
    targetLanguageT1: migrated.targetLanguageT1 || DEFAULT_CONFIG.targetLanguageT1,
    targetLanguageT2: migrated.targetLanguageT2 || DEFAULT_CONFIG.targetLanguageT2,
    siteMappings: Array.isArray(migrated.siteMappings)
      ? migrated.siteMappings
      : [...DEFAULT_CONFIG.siteMappings],
  };
}

/**
 * Chrome Storage Adapter - Config Repository
 */
export class ChromeConfigRepository implements IConfigRepository {
  private subscribers: Set<(config: Config) => void> = new Set();
  private cachedConfig: Config | null = null;

  async getConfig(): Promise<Config> {
    if (this.cachedConfig) {
      return this.cachedConfig;
    }

    const result = await chrome.storage.local.get(STORAGE_KEYS.CONFIG);
    const stored = result[STORAGE_KEYS.CONFIG];

    if (stored) {
      // Migrate legacy fields and merge with defaults to handle new fields
      const migrated = normalizeStoredConfig(stored);
      this.cachedConfig = migrated;
      // Only write back when migration actually changed something
      if (JSON.stringify(stored) !== JSON.stringify(migrated)) {
        await this.saveConfig(this.cachedConfig);
      }
    } else {
      this.cachedConfig = { ...DEFAULT_CONFIG };
      await this.saveConfig(this.cachedConfig);
    }

    return this.cachedConfig;
  }

  async updateConfig(partial: Partial<Config>): Promise<Config> {
    const current = await this.getConfig();
    const updated = { ...current, ...partial };
    await this.saveConfig(updated);
    return updated;
  }

  async resetConfig(): Promise<Config> {
    this.cachedConfig = { ...DEFAULT_CONFIG };
    await this.saveConfig(this.cachedConfig);
    return this.cachedConfig;
  }

  private async saveConfig(config: Config): Promise<void> {
    await chrome.storage.local.set({ [STORAGE_KEYS.CONFIG]: config });
    this.cachedConfig = config;
    this.notifySubscribers(config);
  }

  subscribe(callback: (config: Config) => void): () => void {
    this.subscribers.add(callback);

    // Also listen to Chrome storage changes from other contexts
    const listener = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string
    ) => {
      if (areaName === 'local' && changes[STORAGE_KEYS.CONFIG]) {
        const newConfig = normalizeStoredConfig(changes[STORAGE_KEYS.CONFIG].newValue ?? {});
        this.cachedConfig = newConfig;
        this.notifySubscribers(newConfig);
      }
    };

    chrome.storage.onChanged.addListener(listener);

    // Return unsubscribe function
    return () => {
      this.subscribers.delete(callback);
      chrome.storage.onChanged.removeListener(listener);
    };
  }

  private notifySubscribers(config: Config): void {
    this.subscribers.forEach(callback => callback(config));
  }
}

/**
 * Chrome Storage Adapter - History Repository
 */
export class ChromeHistoryRepository implements IHistoryRepository {
  private subscribers: Set<(entries: HistoryEntry[]) => void> = new Set();
  private cachedHistory: HistoryEntry[] = [];

  async addEntry(entry: HistoryEntry): Promise<void> {
    const history = await this.getHistory();
    const updated = [entry, ...history].slice(0, MAX_HISTORY_ENTRIES);
    await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: updated });
    this.cachedHistory = updated;
    this.notifySubscribers(updated);
  }

  async getHistory(limit?: number): Promise<HistoryEntry[]> {
    if (this.cachedHistory.length > 0) {
      return limit ? this.cachedHistory.slice(0, limit) : this.cachedHistory;
    }

    const result = await chrome.storage.local.get(STORAGE_KEYS.HISTORY);
    this.cachedHistory = result[STORAGE_KEYS.HISTORY] ?? [];

    return limit
      ? this.cachedHistory.slice(0, limit)
      : this.cachedHistory;
  }

  async clearHistory(): Promise<void> {
    await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: [] });
    this.cachedHistory = [];
    this.notifySubscribers([]);
  }

  subscribe(callback: (entries: HistoryEntry[]) => void): () => void {
    this.subscribers.add(callback);

    const listener = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string
    ) => {
      if (areaName === 'local' && changes[STORAGE_KEYS.HISTORY]) {
        const newHistory = changes[STORAGE_KEYS.HISTORY].newValue as HistoryEntry[];
        this.cachedHistory = newHistory;
        this.notifySubscribers(newHistory);
      }
    };

    chrome.storage.onChanged.addListener(listener);

    return () => {
      this.subscribers.delete(callback);
      chrome.storage.onChanged.removeListener(listener);
    };
  }

  private notifySubscribers(entries: HistoryEntry[]): void {
    this.subscribers.forEach(callback => callback(entries));
  }
}

/**
 * Cache storage for LLM responses
 */
export class ChromeCacheStorage {
  async get(key: string): Promise<{ response: string; timestamp: number } | null> {
    const result = await chrome.storage.local.get(STORAGE_KEYS.CACHE);
    const cache = result[STORAGE_KEYS.CACHE] ?? {};

    const entry = cache[key];
    if (entry && Date.now() - entry.timestamp < 60 * 60 * 1000) {
      return entry;
    }

    return null;
  }

  async set(key: string, response: string): Promise<void> {
    const result = await chrome.storage.local.get(STORAGE_KEYS.CACHE);
    const cache = result[STORAGE_KEYS.CACHE] ?? {};

    cache[key] = {
      response,
      timestamp: Date.now(),
    };

    await chrome.storage.local.set({ [STORAGE_KEYS.CACHE]: cache });
  }

  async clear(): Promise<void> {
    await chrome.storage.local.set({ [STORAGE_KEYS.CACHE]: {} });
  }
}
