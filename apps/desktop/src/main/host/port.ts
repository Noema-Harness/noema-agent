/**
 * 宿主端口：Noema 之下那层"原子"——成熟的 agent 应用。
 *
 * 这里只定义 Noema 认得的语义。线协议（ACP 或别的）、启动参数、方言差异
 * 全部留在 `dialects/`，产品代码只问能力，不问宿主名字。
 */

/** 一个宿主能做什么。缺什么就明确为 false，调用方据此降级，不靠猜。 */
export type HostCapabilities = Readonly<{
  /** 能用哪些 MCP 传输把 Noema 的工具递给宿主 */
  mcpTransports: readonly ('stdio' | 'http')[];
  /** 能在进程重启后恢复会话 */
  sessionResume: boolean;
  /** 能列出已有会话 */
  sessionList: boolean;
  /** 会逐次发权限请求，而不是只在启动时定一个模式 */
  permissionPrompts: boolean;
  /** 工具调用是结构化事件，不是从文本里抠 */
  structuredTools: boolean;
  /** 能选模型与推理强度 */
  configOptions: boolean;
  /** 接受图片输入 */
  images: boolean;
}>;

/** 回合的最终状态。只有 accepted 表示"这件事真的做完了"。 */
export type HostTurnStatus =
  | 'accepted'
  | 'refused'
  | 'interrupted'
  | 'failed'
  | 'unknown';

export type HostTurn = Readonly<{
  status: HostTurnStatus;
  /** 宿主自己的停止原因，原样保留，便于诊断 */
  stopReason?: string;
  message?: string;
  /** 宿主报告了用量才有；缺席就是不报告，不编数字 */
  usage?: HostUsage | null;
}>;

/** 宿主自报的本回合 token 用量（ACP 的 usage 是实验字段，可能缺席）。 */
export type HostUsage = Readonly<{
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  thoughtTokens?: number | null;
  cachedReadTokens?: number | null;
  cachedWriteTokens?: number | null;
}>;

/** 回合进行中的结构化事件；产品层只消费这些，不读宿主日志。 */
export type HostEvent =
  | Readonly<{ kind: 'text'; text: string }>
  | Readonly<{ kind: 'thought'; text: string }>
  | Readonly<{
      kind: 'tool';
      toolCallId: string;
      title: string;
      status: string;
      /** 宿主对工具的分类：读、写、执行、搜索、抓取……；没报就是 other */
      toolKind: string;
      /** 宿主报的受影响文件/位置（绝对路径） */
      locations?: readonly string[];
    }>
  | Readonly<{
      kind: 'plan';
      entries: readonly Readonly<{ content: string; status: string }>[];
    }>
  | Readonly<{
      /** 宿主报告的文件改动；证据与回滚用它，不靠事后猜 */
      kind: 'file';
      toolCallId: string;
      path: string;
      oldText: string | null;
      newText: string;
    }>;

export type HostPermissionRequest = Readonly<{
  requestId: string;
  sessionId: string;
  title: string;
  options: readonly Readonly<{ id: string; label: string; kind: string }>[];
}>;

/** `optionId` 为空表示拒绝；没有处理器时一律按拒绝处理（fail closed）。 */
export type HostPermissionDecision = Readonly<{ optionId: string | null }>;

/** 宿主自报的配置项（模型、推理强度等）；只有列出来的值才能设。 */
export type HostConfigOption = Readonly<{
  id: string;
  name: string;
  currentValue: string | boolean | null;
  choices: readonly Readonly<{
    value: string;
    label: string;
    group?: string;
  }>[];
}>;

/** 宿主已经配置好的一个模型；value 是设给宿主的原值，label 只用于显示。 */
export type HostModelChoice = Readonly<{
  value: string;
  label: string;
  /** provider 的显示名；宿主没分组时为 null */
  group?: string;
}>;

/** 宿主自报的运行模式（权限预设/计划模式等）。 */
export type HostMode = Readonly<{
  id: string;
  name: string;
  description?: string;
}>;
export type HostModes = Readonly<{
  currentModeId: string;
  available: readonly HostMode[];
}>;

/** 一次探测得到的宿主能力：模型目录 + 配置项 + 模式。 */
export type HostCatalog = Readonly<{
  models: readonly HostModelChoice[];
  options: readonly HostConfigOption[];
  modes?: HostModes;
}>;

export type HostSession = Readonly<{
  /** Noema 侧会话 id：宿主会话 id 变了它也不变 */
  id: string;
  /** 握手后按宿主自报收紧过的能力 */
  capabilities: HostCapabilities;
  /** 宿主自己的会话 id，只用于和宿主对话 */
  providerSessionId: string;
  /** 宿主自报的运行模式；没报就没有 */
  readonly modes?: HostModes;
  /** 切宿主模式；宿主没支持时拒绝 */
  setMode?(modeId: string): Promise<void>;
  /** 宿主自报的配置项；不在列表里的值不许设 */
  options: readonly HostConfigOption[];
  prompt(
    text: string,
    onEvent: (event: HostEvent) => void,
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<HostTurn>;
  /** 改宿主的配置项（模型、推理强度等）；宿主没这能力时应报错而不是静默。 */
  setOption(configId: string, value: string | boolean): Promise<void>;
  cancel(): Promise<void>;
  close(): Promise<void>;
}>;

/** 宿主自己记录的会话，只用于恢复和列清单，不当产品对象。 */
export type HostSessionRecord = Readonly<{
  id: string;
  cwd: string;
  title: string | null;
  updatedAt: string | null;
}>;

export type HostOpenOptions = Readonly<{
  /** 绝对路径；宿主以它为工作区根 */
  workspace: string;
  /** Noema 侧稳定会话 id */
  sessionId: string;
  /** 额外的环境变量（凭据、宿主主目录） */
  env?: Readonly<Record<string, string>>;
  /** 递给宿主的 MCP 服务声明，格式由方言决定 */
  mcpServers?: readonly unknown[];
  /** 宿主启动前需要的配置（模型、网关地址等）；怎么用由方言决定 */
  config?: Readonly<Record<string, string>>;
  /** 已有的三档权限设置；缺省 ask（没有处理器时即拒绝） */
  permissionMode?: 'read-only' | 'ask' | 'allow';
  onPermission?: (
    request: HostPermissionRequest,
  ) => Promise<HostPermissionDecision>;
}>;

export interface HostAdapter {
  readonly id: string;
  readonly label: string;
  /** 连接前就要知道的能力；连接后按宿主自报再收紧 */
  readonly capabilities: HostCapabilities;
  /** 本机能不能跑：可执行文件在不在、版本够不够 */
  probe(): Promise<boolean>;
  /**
   * 宿主自己已经配好的模型：开一个临时会话读它的配置项，读完就关。
   * 宿主没有可列出的模型时返回空数组，而不是报错。
   */
  catalog?(options: HostOpenOptions): Promise<HostCatalog>;
  open(options: HostOpenOptions): Promise<HostSession>;
  /** 方言知道"我方模型名"在宿主里的写法（例如复合值）；不知道就不提供。 */
  modelValue?(model: string): string | null;
  /** 恢复宿主自己的会话；宿主不支持时应当拒绝，而不是开新的。 */
  resume?(
    options: HostOpenOptions,
    providerSessionId: string,
  ): Promise<HostSession>;
  /** 列出宿主自己的会话；只用于诊断与恢复。 */
  listSessions?(
    options: HostOpenOptions,
  ): Promise<readonly HostSessionRecord[]>;
}

export const NO_CAPABILITIES: HostCapabilities = {
  mcpTransports: [],
  sessionResume: false,
  sessionList: false,
  permissionPrompts: false,
  structuredTools: false,
  configOptions: false,
  images: false,
};
