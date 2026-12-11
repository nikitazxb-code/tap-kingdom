import { deserialize, serialize, type GameState } from '../core/state';
import type { PlatformStorage } from '../platform/IPlatform';

/** Два слота в одном блобе: текущий и предыдущий — откат при повреждении. */
interface Envelope {
  cur: string;
  prev: string | null;
}

export class SaveManager {
  private last: string | null = null;

  constructor(private storage: PlatformStorage) {}

  async load(now: number): Promise<GameState | null> {
    const text = await this.storage.load();
    if (!text) return null;
    let env: Envelope;
    try {
      env = JSON.parse(text) as Envelope;
    } catch {
      return null;
    }
    for (const slot of [env.cur, env.prev]) {
      if (!slot) continue;
      try {
        const s = deserialize(slot, now);
        this.last = slot;
        return s;
      } catch (e) {
        console.warn('save slot broken', e);
      }
    }
    return null;
  }

  async save(s: GameState, now: number): Promise<void> {
    s.savedAt = now;
    const cur = serialize(s);
    const env: Envelope = { cur, prev: this.last };
    await this.storage.save(JSON.stringify(env));
    this.last = cur;
  }
}
