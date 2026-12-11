type Handler<T> = (payload: T) => void;

export class EventBus<Events extends object> {
  private handlers: { [K in keyof Events]?: Handler<Events[K]>[] } = {};

  on<K extends keyof Events>(type: K, fn: Handler<Events[K]>): () => void {
    const list = (this.handlers[type] ??= []);
    list.push(fn);
    return () => list.splice(list.indexOf(fn) >>> 0, 1);
  }

  emit<K extends keyof Events>(type: K, payload: Events[K]): void {
    const list = this.handlers[type];
    if (list) for (const fn of list.slice()) fn(payload);
  }
}

export interface GameEvents {
  tap: { gold: number; crit: boolean };
  built: { id: number };
  upgraded: { id: number; tierUp: boolean };
  demolished: { id: number };
  hallUpgraded: { level: number; tierUp: boolean };
  offline: { seconds: number; gold: number; res: number };
}
