/** 宿主层自己的错误：只带一个稳定的 code，产品层按 code 分支，不看实现细节。 */
export class HostRuntimeError extends Error {
  declare code: string;
  declare details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HostRuntimeError';
    this.code = code;
    if (details) this.details = details;
  }
}
