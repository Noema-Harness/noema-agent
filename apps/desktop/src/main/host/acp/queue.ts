/**
 * 一个会话的事件队列：宿主按顺序推，回合在"取空且本轮已结束"时收口。
 * 只服务 acp/host，不外露。
 */
export class SessionQueue<T> {
  private items: T[] = [];
  private waiters: (() => void)[] = [];

  push(item: T): void {
    this.items.push(item);
    this.notify();
  }

  /** 同步取；没有就返回 undefined。 */
  take(): T | undefined {
    return this.items.shift();
  }

  /** 等下一次"有新事件或状态变了"；调用方醒来后自己重新判断。 */
  wait(): Promise<void> {
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  notify(): void {
    for (const waiter of this.waiters.splice(0)) waiter();
  }

  clear(): void {
    this.items.length = 0;
    this.notify();
  }
}
