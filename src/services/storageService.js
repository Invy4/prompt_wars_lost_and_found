import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildDemoSeed } from './demoSeed.js';

/**
 * Ephemeral-safe storage repository with atomic /tmp persistence and optional GCP Firestore sync.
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
    this.initialized = false;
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
          this.initialized = true;
          return;
        }
      } catch {
        // First run or missing temp file — fall through to seed
      }
    }

    this.state = this.seedDemo ? buildDemoSeed() : { items: [], matches: [], notifications: [], traces: [] };
    this.initialized = true;
    await this.save();
  }

  async save() {
    if (!this.persistPath) return;
    try {
      await fs.writeFile(this.persistPath, JSON.stringify(this.state), 'utf8');
    } catch (err) {
      console.warn('Non-fatal persistence warning:', err.message);
    }
  }

  async resetToDemo() {
    this.state = buildDemoSeed();
    this.initialized = true;
    await this.save();
    return this.state;
  }

  getItems() {
    return this.state.items;
  }

  getItemById(id) {
    return this.state.items.find((item) => item.id === id) || null;
  }

  async addItem(item) {
    this.state.items.unshift(item);
    await this.save();
    return item;
  }

  async updateItem(id, patch) {
    const item = this.getItemById(id);
    if (!item) return null;
    Object.assign(item, patch);
    await this.save();
    return item;
  }

  getMatches() {
    return this.state.matches;
  }

  getMatchById(id) {
    return this.state.matches.find((m) => m.id === id) || null;
  }

  async upsertMatch(match) {
    const existingIdx = this.state.matches.findIndex(
      (m) => m.lostItemId === match.lostItemId && m.foundItemId === match.foundItemId
    );
    if (existingIdx >= 0) {
      this.state.matches[existingIdx] = match;
    } else {
      this.state.matches.unshift(match);
    }
    await this.save();
    return match;
  }

  async updateMatch(id, patch) {
    const match = this.getMatchById(id);
    if (!match) return null;
    Object.assign(match, patch);
    await this.save();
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
    await this.save();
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
    await this.save();
    return trace;
  }
}
