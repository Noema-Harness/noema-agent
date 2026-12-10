const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;

/** 工具暴露在哪些执行面：宿主 MCP、原生循环、工单执行者。 */
export const TOOL_EXPOSURES = ['host-mcp', 'native', 'work'] as const;
export type ToolExposure = (typeof TOOL_EXPOSURES)[number];

/** 工具会改变什么。审批和权限过滤只认这几档，不看工具名。 */
export const TOOL_SIDE_EFFECTS = ['none', 'read', 'write', 'spawn'] as const;
export type ToolSideEffect = (typeof TOOL_SIDE_EFFECTS)[number];

/** 某个 agent 的工具授权：授予的与撤销的，按名字。 */
export type ToolGrants = {
  granted?: readonly string[];
  revoked?: readonly string[];
};

/**
 * Product-owned tool registry. It defines what Noema can do, independent of
 * the transport that exposes those tools to an agent runtime. MCP is one
 * binding; the native loop can call the same registry directly.
 */
export type NoemaToolDefinition = {
  name: string;
  description: string;
  inputSchema: object;
  handler: (args: any) => unknown;
  /** 不写表示三个执行面都可暴露；写了就只在这些面出现。 */
  exposure?: readonly ToolExposure[];
  /** 不写按 'write' 处理：默认不把未知工具当成只读。 */
  sideEffect?: ToolSideEffect;
  [key: string]: unknown;
};

export class NoemaToolRegistry {
  #tools = new Map<string, Readonly<NoemaToolDefinition>>();

  constructor(definitions: NoemaToolDefinition[] = []) {
    for (const definition of definitions) this.register(definition);
  }

  register(definition: NoemaToolDefinition) {
    if (!definition || typeof definition !== 'object') {
      throw new TypeError('tool definition must be an object');
    }
    const { name, description, inputSchema, handler, exposure } = definition;
    if (typeof name !== 'string' || !TOOL_NAME.test(name)) {
      throw new TypeError('tool name is invalid');
    }
    if (typeof description !== 'string' || !description.trim()) {
      throw new TypeError(`tool ${name} requires a description`);
    }
    if (!inputSchema || typeof inputSchema !== 'object') {
      throw new TypeError(`tool ${name} requires an input schema`);
    }
    if (typeof handler !== 'function') {
      throw new TypeError(`tool ${name} requires a handler`);
    }
    if (exposure !== undefined) {
      const valid =
        Array.isArray(exposure) &&
        exposure.length > 0 &&
        exposure.every((value) => TOOL_EXPOSURES.includes(value));
      if (!valid) {
        throw new TypeError(`tool ${name} has invalid exposure`);
      }
    }
    if (
      definition.sideEffect !== undefined &&
      !TOOL_SIDE_EFFECTS.includes(definition.sideEffect)
    ) {
      throw new TypeError(`tool ${name} has invalid sideEffect`);
    }
    if (this.#tools.has(name)) {
      throw new Error(`tool ${name} is already registered`);
    }
    this.#tools.set(
      name,
      Object.freeze({ ...definition, name, description, inputSchema, handler }),
    );
    return this;
  }

  get(name: string) {
    return this.#tools.get(name) ?? null;
  }

  list() {
    return [...this.#tools.values()];
  }

  /** 某个执行面能看到的工具；没有 exposure 的工具在三个面都可见。 */
  listFor(exposure: ToolExposure) {
    return this.list().filter(
      (tool) => !tool.exposure || tool.exposure.includes(exposure),
    );
  }

  /**
   * 按 agent 的授权过滤：撤销的明确排除；授予列表非空时只保留其中（和明确授予的）。
   * 两者都为空就是"没配置"，默认全开——这是给以后按 agent 收紧权限的入口，
   * 不在还没有界面的时候偷偷改变现有行为。
   */
  listForAgent(exposure: ToolExposure, grants: ToolGrants | null | undefined) {
    const revoked = new Set(grants?.revoked ?? []);
    const granted = grants?.granted ?? [];
    const allowList = granted.length ? new Set(granted) : null;
    return this.listFor(exposure).filter(
      (tool) =>
        !revoked.has(tool.name) && (!allowList || allowList.has(tool.name)),
    );
  }

  async execute(name: string, args: unknown) {
    const tool = this.#tools.get(name);
    if (!tool) throw new Error(`unknown tool: ${name}`);
    return tool.handler(args);
  }
}

export function createNoemaToolRegistry(
  definitions: NoemaToolDefinition[] = [],
) {
  return new NoemaToolRegistry(definitions);
}
