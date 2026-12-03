// Minimal synchronous event bus. Listener failures never block other listeners.

import type { EventBus } from './types';

export class EventBusImpl implements EventBus {
  private listeners = new Map<string, Set<(payload: unknown) => void>>();

  on<T = unknown>(event: string, cb: (payload: T) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(cb as (payload: unknown) => void);
    return () => {
      const current = this.listeners.get(event);
      if (!current) return;
      current.delete(cb as (payload: unknown) => void);
      if (current.size === 0) this.listeners.delete(event);
    };
  }

  emit<T = unknown>(event: string, payload: T): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const cb of [...set]) {
      try {
        cb(payload);
      } catch (error) {
        // A faulty subscriber must not break the emitter (e.g. a render error).
        console.error(`[vaultnote] listener for "${event}" failed`, error);
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
