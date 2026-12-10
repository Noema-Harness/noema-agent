import type { HostAdapter } from './port.ts';

/**
 * 执行器注册表：按 id 管理可替换的宿主，记录"当前是谁"。
 *
 * 换宿主不是重连：绑定的会话、工具通道、模型路由都属于某个具体 host。
 * 产品层只从 current() 拿执行器，不把 HostAdapter 存成单例——这样加第二个
 * 宿主（另一份订阅、另一套模型）时，切换只是 select(id)，不用改调用点。
 */
export type HostRegistry = {
  list(): HostAdapter[];
  current(): HostAdapter;
  has(id: string): boolean;
  select(id: string): HostAdapter;
  onChange(
    handler: (next: HostAdapter, previous: HostAdapter | null) => void,
  ): () => void;
};

export function createHostRegistry({
  adapters,
  initialId = null,
}: {
  adapters: HostAdapter[];
  initialId?: string | null;
}): HostRegistry {
  if (!Array.isArray(adapters) || adapters.length === 0) {
    throw new TypeError('host registry requires at least one adapter');
  }
  const byId = new Map<string, HostAdapter>();
  for (const adapter of adapters) {
    if (!adapter || typeof adapter.id !== 'string' || !adapter.id) {
      throw new TypeError('host adapter requires an id');
    }
    if (byId.has(adapter.id)) {
      throw new Error(`duplicate host adapter: ${adapter.id}`);
    }
    byId.set(adapter.id, adapter);
  }
  const fallback = adapters[0];
  let current =
    initialId && byId.get(initialId)
      ? (byId.get(initialId) as HostAdapter)
      : fallback;
  const handlers = new Set<
    (next: HostAdapter, previous: HostAdapter | null) => void
  >();

  return {
    list: () => [...byId.values()],
    current: () => current,
    has: (id) => byId.has(id),
    select(id) {
      const next = byId.get(id);
      if (!next) throw new Error(`unknown host: ${id}`);
      const previous = current;
      current = next;
      if (previous.id !== next.id) {
        for (const handler of handlers) {
          try {
            handler(next, previous);
          } catch {
            // 监听者失败不能挡住切换。
          }
        }
      }
      return next;
    },
    onChange(handler) {
      if (typeof handler !== 'function') {
        throw new TypeError('onChange requires a function');
      }
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  };
}
