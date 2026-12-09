import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildDemoSeed } from './demoSeed.js';

/**
 * Ephemeral-safe repository with O(1) Map indexes and coalesced async disk persistence.
 */
export class StorageService {
  /**
   * @param {{ persistPath?: string | null, seedDemo?: boolean }} [options]
   */
  constructor(options = {}) {
    this.persistPath =
      options.persistPath === undefined
        ? path.join(os.tmpdir(), 'lost-found-detective-store.json')
        : options.persistPath;
    this.seedDemo = options.seedDemo !== false;
    this.state = { items: [], matches: [], notifications: [], traces: [] };
    this.itemsById = new Map();
    this.matchesById = new Map();
    this.matchesByPair = new Map();
    this.initialized = false;
    this.saveTimer = null;
    this.writePromise = Promise.resolve();
  }

  rebuildIndexes() {
    this.itemsById.clear();
    this.matchesById.clear();
    this.matchesByPair.clear();

    for (const item of this.state.items) {
      this.itemsById.set(item.id, item);
    }
    for (const match of this.state.matches) {
      this.matchesById.set(match.id, match);
      this.matchesByPair.set(`${match.lostItemId}:${match.foundItemId}`, match);
    }
  }

  async init() {
    if (this.initialized) return;
    if (this.persistPath) {
      try {
        const raw = await fs.readFile(this.persistPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.items)) {
          this.state = {
            items: parsed.items || [],
            matches: parsed.matches || [],
            notifications: parsed.notifications || [],
            traces: parsed.traces || []
          };
          this.rebuildIndexes();
          this.initialized = true;
          return;
        }
      } catch {
        // First run or missing temp file — fall through to seed
      }
    }

    this.state = this.seedDemo ? buildDemoSeed() : { items: [], matches: [], notifications: [], traces: [] };
    this.rebuildIndexes();
    this.initialized = true;
    this.scheduleSave();
  }

  /**
   * Coalesces rapid state updates into a single serialized write per burst.
   */
  scheduleSave() {
    if (!this.persistPath || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flush();
    }, 40);
    this.saveTimer.unref?.();
  }

  async flush() {
    if (!this.persistPath) return;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const snapshot = JSON.stringify(this.state);
    this.writePromise = this.writePromise
      .then(() => fs.writeFile(this.persistPath, snapshot, 'utf8'))
      .catch((err) => console.warn('Non-fatal persistence warning:', err.message));
    await this.writePromise;
  }

  async resetToDemo() {
    this.state = buildDemoSeed();
    this.rebuildIndexes();
    this.initialized = true;
    await this.flush();
    return this.state;
  }

  getItems() {
    return this.state.items;
  }

  getItemById(id) {
    return this.itemsById.get(id) || null;
  }

  async addItem(item) {
    this.state.items.unshift(item);
    this.itemsById.set(item.id, item);
    this.scheduleSave();
    return item;
  }

  async updateItem(id, patch) {
    const item = this.itemsById.get(id);
    if (!item) return null;
    Object.assign(item, patch);
    this.scheduleSave();
    return item;
  }

  getMatches() {
    return this.state.matches;
  }

  getMatchById(id) {
    return this.matchesById.get(id) || null;
  }

  getMatchByPair(lostItemId, foundItemId) {
    return this.matchesByPair.get(`${lostItemId}:${foundItemId}`) || null;
  }

  async upsertMatch(match) {
    const pairKey = `${match.lostItemId}:${match.foundItemId}`;
    const existing = this.matchesByPair.get(pairKey);
    if (existing) {
      Object.assign(existing, match);
      this.matchesById.set(existing.id, existing);
    } else {
      this.state.matches.unshift(match);
      this.matchesById.set(match.id, match);
      this.matchesByPair.set(pairKey, match);
    }
    this.scheduleSave();
    return this.matchesById.get(match.id);
  }

  async updateMatch(id, patch) {
    const match = this.matchesById.get(id);
    if (!match) return null;
    Object.assign(match, patch);
    this.scheduleSave();
    return match;
  }

  getNotifications() {
    return this.state.notifications;
  }

  async addNotification(note) {
    this.state.notifications.unshift(note);
    if (this.state.notifications.length > 40) {
      this.state.notifications.length = 40;
    }
    this.scheduleSave();
    return note;
  }

  getTraces() {
    return this.state.traces;
  }

  async addTrace(trace) {
    this.state.traces.unshift(trace);
    if (this.state.traces.length > 60) {
      this.state.traces.length = 60;
    }
    this.scheduleSave();
    return trace;
  }
}
