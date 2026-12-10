/**
 * 方言清单：新增一个宿主 = 在这里加一行 + 一个方言文件。
 * 别的地方不出现宿主名字（source:check 会拦）。
 */
import { dshDialect } from './dsh.ts';

import type { AcpDialect } from '../acp/host.ts';

export function dialects(options: {
  userDataPath: string;
}): readonly AcpDialect[] {
  return [dshDialect(options)];
}
