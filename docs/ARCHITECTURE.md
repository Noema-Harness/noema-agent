# ARCHITECTURE

Authority: 本文件是 Noema 当前系统结构、模块职责、数据边界和代码地图的唯一权威来源。
Update when: 模块边界、进程/依赖方向、数据库 schema、执行路径、外部运行时或代码地图变化。
Does not own: 产品定义与用户可观察行为（见 [PRODUCT](PRODUCT.md)）；长期决定与理由（记录在提交信息与本文的取舍说明里）；当前版本、测试和交付状态（见 [STATUS](STATUS.md)）；开发/发布命令（见 [OPERATIONS](OPERATIONS.md)）；维护规则（见 [AGENTS](../AGENTS.md)）。

## 1. 结构原则

Noema 是一个本地 Electron 应用，不是把所有能力塞进一个进程的单体。结构服从三条边界：

- **身份与执行分离**：Noema 拥有长期记忆、判断和最终责任；执行者拥有工作会话、工具和工作区。执行结果回到 Noema，但执行者的工作过程不被伪装成 Noema 的第二人格。
- **渲染与事实分离**：renderer 只持有视图状态；main 拥有业务编排、持久化和执行；shared 只放跨进程契约。renderer 不直接访问数据库或执行命令。
- **写入与证据分离**：Noema 不直接写文件；所有写入经过工单、工作区身份和命令/文件工具，结果与证据回到任务记录和对话。模型自述不构成证据。

## 2. 进程与依赖方向

```text
renderer (React)
  -> shared contracts
  -> preload (contextBridge)
  -> main IPC
  -> main services
  -> stores / adapters / work runtime
  -> SQLite / Windows Runner / DSH
```

- `shared` 不反向导入 `main`/`preload`；`main` 不导入 `renderer`。
- `window.noema` 由 `shared/bridge/create-bridge.ts` 组装，只依赖 `BridgeTransport`（`invoke` 一次请求、`on` 一次事件）；通道名、授权与业务判断不在传输里。桌面传输是 `preload/electron-transport.ts`，宿主分发是 `main/ipc/bridge-router.ts`（D-20261116-platform-layers 第④刀）。
- IPC handler 只解析参数、调用 service、返回结果；业务判断在 main service。窗口授权留在宿主 `root-ipc.mjs`，不属于分发。
- store 只做持久化、事务和映射；service 只编排用例；adapter 只封装外部进程/API。
- 外部运行时（DSH、Windows Runner、模型服务）通过适配层进入；产品对象、工单、工作区和证据不随运行时改变。

### 2.1 宿主层：成熟 agent 应用是原子，Noema 只做自己的架构

Noema 不自造 agent 底座（模型循环、工具循环、上下文压缩、沙箱、审批原语）。它们交给成熟 agent 应用；
Noema 保留差异化与数据主权：个体身份与记忆、房间与成员、项目与工单、证据与回滚、界面。

- `main/host/port.ts`：宿主端口。`HostAdapter`（id/label/capabilities/probe/open）与 `HostSession`
  （prompt/cancel/close），事件是结构化的（text/thought/tool/plan），能力缺失时明确降级。
- `main/host/acp/`：ACP（Agent Client Protocol）实现：握手协商能力、新建会话、回合结算、权限请求、取消、关闭。
  回合状态只认宿主的 `stopReason`（进程退出、spawn 成功都不算完成）；没有权限处理器时 fail closed。
- `main/host/dialects/`：唯一允许出现宿主名字的地方。一个宿主 = 一个方言文件 + `dialects/index.ts` 一行。
- `main/host/catalog.ts`：按能力挑宿主（`pickHosts`/`availableHosts`）；产品代码只问能力，不问名字。

约束：`main/host/` 里除 `dialects/` 外出现宿主名字，`npm run source:check` 直接拒绝。换宿主不改产品代码，
新增宿主只加方言。当前登记 `dsh`（它自带 `dsh-acp` 标准 ACP 服务端，用 `dsh --profile acp` 启动）。

现状：**主聊对话已经走宿主端口**（`runtime/dsh-chat-runtime.ts` 按 `open`/`resume` + `prompt` 工作，
模型只在宿主列出的值里设，列不出来就用宿主默认）；**工单执行也已经走宿主端口**（`host/work.ts` 实现
`WorkRuntime.startTask`，事件仍按 `WorkRuntimeEvent` 回给 core）。旧的 headless 适配器已删除。宿主自报的配置项（`HostSession.options`）是对外契约的一部分：不在列表里的值不许设。

模型访问归宿主：Noema 不再把自家网关的模型名硬塞进去。宿主列出的值里能匹配上就选它，匹配不上就用
宿主默认路由；宿主没有那条路由的凭据时，它会给出明确错误（实测 `deepseek-official` 无 key、
`deepseek-account` 可用）。需要在宿主里接回 Noema 的网关时，走方言的 `launchPatch`（启动前写一份
临时补丁，把宿主的默认 provider 指向 `noema-model`）＋`modelValue`（我方模型在宿主里的复合写法）；
已实测补丁生效后宿主会多出 `["noema-model","<model>"]` 选项并可被选中。

**不变量：宿主会话是可丢弃的缓存。** Noema 的对话记录与证据才是唯一真相；任何宿主都必须能只靠重建
路径接上，`resume` 只用来省 token，不用来保证连续性。会话记录绑定 `hostId`（`app_settings` 的
`agent_chat_host:<agent>`）：绑定与当前宿主不一致时不 resume，改为 `buildHandoffBrief` 生成交接说明
（有界历史 + 换了执行者 + 工作区）后新建会话，并记一条 `host.switched` 诊断。宿主内部的压缩摘要、
子会话、终端与正在跑的回合不迁移：先结束或取消，再重派。

文件改动也走端口：ACP 的 `tool_call` 携带 diff 时，端口额外发一条 `file` 事件（路径 + 旧/新内容），
证据与回滚用它，不靠事后比对工作区。诊断只记路径与"新建/修改"，不记内容。

## 3. 组织对象与会话拓扑

产品对象定义见 [PRODUCT](PRODUCT.md)；这里只记录结构关系。

### 3.1 AgentRuntime 核心

所有 Agent 都由同一个 `AgentRuntime` 承载，Noema、执行者、专业联系人、管理 Agent 不是不同类。核心只回答“一个个体如何独立存在、被授权、留下证据”，不包含市场、团队、项目、六模块或 UI 的业务逻辑。

不可变核心（运行时不可被来源条目或技能包静默改写，只能显式迁移）：

| 核心项         | 内容                                                           |
| -------------- | -------------------------------------------------------------- |
| 身份与生命周期 | 稳定 `agentId`、创建/招募/暂停/归档状态、来源条目和版本        |
| 个体环境       | 私有会话/上下文、记忆命名空间、Agent Home、工作区绑定          |
| 授权边界       | 工具授权、工作区/网络范围、默认拒绝和审批规则                  |
| 事件日志       | 追加式、有序的个体事件流；动作、命令、文件、结果、证据都可追溯 |
| 运行时契约     | 模型/运行时适配接口、工具调用、取消、恢复和错误边界            |
| 证据与来源     | 结果指向事件、文件、命令和来源条目版本，不依赖聊天文案         |

分层：不可变核心 → 市场条目层（岗位说明、随附技能、工具与 MCP 建议）→ 个体层（记忆、会话、工作区、用户覆盖）。条目更新只改条目层；个体数据和身份不被覆盖。

耦合约束：`AgentRuntime` 不导入市场、团队、项目、六模块或 renderer；这些层组合核心，反向依赖禁止。核心以显式 schema 版本迁移，不做静默重写。

- **Noema**：一个常驻会话；唯一对用户负责的实体。Noema 不加入团队或项目。
- **执行者（Executor）**：一个岗位/身份对应一个执行者；一条常驻会话，项目内额外 fork 项目会话；团队场景共用常驻会话。
- **负责人（Lead）**：团队负责人与 Noema 一样只有一条常驻会话，且没有项目会话；协调走事项线程，需要拍板时才发起会议。
- **项目 fork**：项目创建后，参与执行者从各自最新常驻会话 fork 项目会话；团队负责人保留常驻会话做协调。项目结束归档项目会话，整体复盘后回到常驻线。
- **团队是一等对象**（2026-12-11 修订，取代早期 D-019 的“无团队对象”结论）：团队常驻、成员可选加入；项目属于团队，负责人即团队负责人。
- **团队**：常驻的成员聚合，服务同一目标；成员可选加入，团队负责人是团队内唯一负责人。
- **项目**：属于且只属于一个团队；有团队负责人、计划、事项、证据和验收。
- **会议**：团队负责人发起的临时决策现场；有议题、参与者、纪要与决定，结束归档。
- **事项**：正式行为的统一名字（立项/指派/里程碑/验收/变更/决定），有状态机与证据；工单只是 type=assignment。每个事项带一条**事项线程**，承载提案、指派、进展、汇报、验收与回滚。
- **通信原语**：私聊（用户↔成员，持久）、会议（同步决策，临时）、事项线程（异步正式协作）；团队空间是结构化面板，不是聊天室。
- **Agent 市场**：成员的来源，不是独立人格；官方条目与用户分享条目都经人工审核，招入后保留来源条目/版本，不按人数复制同一条目。
- **对话窗口**：每个成员一条与用户的私聊，作者只有用户与该成员；Noema 与成员的交流放在临时会议线程，会议进行时在参与者私聊里显示状态入口；常驻群聊取消。
- **工单**：一次执行的工作单元；有承接人、目标、工作区、步骤、文件变更和结果。工单不是用户维护的任务卡。

当前实现已在旧的 room/branch 结构上补了执行者常驻私聊入口和项目显式负责人；项目 fork、负责人自动提案与默认 A 审批尚未落地。本文件只写结构与不变量，不写路线图；未交付项见 STATUS 与看板。

### 3.1a 应用层与宿主层的边界（参考 Orca）

Orca 把自己定位成**工作台**：它不自带 agent，管的是 worktree、终端、pane、会话指针与状态汇总；agent 循环、模型、工具、权限、上下文都在被它拉起来的 CLI agent 里。Noema 采用同一条边界。

| 事实 | 拥有者 | 应用层做什么 |
| ---- | ------ | ------------ |
| agent 循环、模型调用、上下文与压缩 | 宿主 | 只发任务、读端口事件 |
| 模型清单与选路、provider 凭据 | 宿主 | 读宿主列出的值，选中时把原值设回去；不自己连模型服务、不保存密钥 |
| 工具执行、沙箱、MCP 客户端 | 宿主 | 把自己的能力作为一个 MCP 服务器递给宿主；不提供工具实现 |
| 权限策略与逐次审批请求 | 宿主 | 呈现请求、回传决定、记审计；不自造权限档、不自行放行 |
| 宿主会话与其内部历史 | 宿主 | 保存会话指针与绑定；换宿主时生成有界交接，不迁移宿主私有状态 |
| 身份、成员/团队/项目/会议/事项、记忆档案、证据与回放 | 应用 | 全权拥有；这是应用的产品边界 |
| 对话记录、轨迹、审批结果 | 应用 | 落库、渲染、刷新后可读 |
| 宿主注册、启动、切换、探活 | 应用 | 只做生命周期与能力协商 |
| 工作区选择、角色提示词、任务说明 | 应用 | 组织成宿主的输入 |

禁止项（出现即视为耦合缺陷）：

- 应用自己创建模型客户端、读取或保存模型密钥、自己枚举模型；
- 应用自己执行工具或文件操作来"补"宿主没做的部分；
- 应用自己定义权限枚举并映射成宿主开关，而不是使用宿主的请求；
- 应用复制宿主的上下文、压缩摘要或子会话；
- 设置里出现宿主已经拥有的配置入口。

设置界面因此只保留应用自己拥有的事（伙伴、团队入口）；模型在对话框选，权限请求随任务弹出。

### 3.2 当前实现（阶段 1–4）

- `apps/desktop/src/main/agents/agent-runtime-core.ts` 提供最小不可变核心：`agentId`、角色、Agent Home、工作区、记忆/会话命名空间、工具授权、运行时适配器、追加式 JSONL 事件日志（`<Agent Home>/events.jsonl`）。事件只有 append/read，没有更新或删除。
- `createAgentRuntimePair` 在 `userData/agents/noema` 和 `userData/agents/noema-executor/workspace` 创建两个独立个体环境；测试覆盖隔离、持久化、序号恢复、并发追加和非法输入。
- 当前只有 Noema 主对话接入运行时事件：`SocialChatService` 在 `turn.started/completed/failed/interrupted` 写入 Noema 的日志；读取失败只记录诊断，不影响回复。Core Chat 不经过 `RootAgent`，`RootAgent` 上的旧事件桥不再作为当前路径。
- Noema 自身工具调用通过 `chat-trace` 内联显示在回复正文上方；普通回答没有工具时不显示轨迹。工具调用和结果以 `stepId` 成对保存，渲染层不把结果覆盖掉调用。
- 边界：工单的逐步证据仍留在工单记录里（`social_work_tasks` 的 executionSteps / fileChanges /
  commandBatches），因为那是验收与回滚的依据；聊天轨迹只回答"这一轮做了什么"。两者共用
  `TurnTrace` 渲染，但数据各归其主，不互相复制。
- 宿主自报的 token 用量（ACP `usage`，实验字段）随回合出端口：`HostTurn.usage`，
  解析不了就是 `null`；主聊把它记进 `model_usage_records`，不报告就不记。
- 宿主的权限请求也进这条轨迹：pproval 记录先落库为 running、界面出现允许/拒绝按钮，人回答（或 120s 超时）后落库为完成/拒绝并回给宿主；关停时未回答的一律按拒绝解决。
- 模型由宿主提供：`HostAdapter.models()` 用一次临时 `session/new` 读宿主自报的模型清单，界面与选择都以此为准；Noema 网关只在用户显式配置时作为额外路由注入（补丁 + `NOEMA_MODEL_API_KEY`），不是运行前提。
- 共享 MCP 服务器装在账号级（`social_mcp_servers`），启用的条目在每次开宿主会话时注入宿主；工具授权仍按 Agent 单独给，安装与授权是两件事。
- 宿主的执行事件同样落在这条轨迹上：`social_message_traces`（迁移 45）按回复消息保存
  工具、文件改动与计划，`key` 相同的写入原地更新；界面用同一套渲染读实时事件或落库轨迹，
  刷新之后轨迹仍在。宿主私有格式不进这里，只有端口事件。
- Noema 主聊创建项目走两阶段：propose_project_team 只写入 project_team_proposals 的待决记录，不创建项目；decide_project_team 在用户确认后创建项目与成员。两者作为 MCP 工具注册到 Core Chat 的 chatToolSession；项目群内继续使用 create_project_team 增补已有项目成员。
- 仍有限制：执行者实际执行仍由 `SocialWorkService`/DSH 承担，执行者核心已创建但还没有自己的运行事件；专业联系人目前只有 `social_agents` 行与提示词，未接入 `AgentRuntimeCore`；负责人自动提案与默认 A 审批、项目长期群、工作区文件回滚、六模块均未实现。对话历史按 D-018 使用 SQLite 不可变快照，不引入外部 Git。

### 3.3 一个个体当前由什么组成（0.7.6）

| 部分           | 存在何处                                                                                                                                       | 谁能改                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 身份与专业范围 | `social_agents` 的 `name`/`headline`/`description`，拼成 `system_prompt`                                                                       | 用户或 Noema 建成员/改资料时整段重写，无版本                 |
| 来源条目       | `social_agents.origin_listing_id/origin_version`、`social_marketplace_listings`（8 条官方播种）                                                | 市场招入时写入；条目本身可由审核流程发布与撤销                |
| 项目关系       | `social_project_sessions`（`project_id`/`agent_id`/`room_id`/`status`）                                                                        | 项目创建与成员增补                                           |
| 经历与技能     | `social_agent_asset_revisions`：`identity.md`、`instructions.md`、`memory.md`、`experiences/*.md`、`skills/*/SKILL.md`，append-only + 删除墓碑 | 目前只有 `manage_member_assets` 工具；没有用户编辑或撤回界面 |
| 运行时个体     | `<Agent Home>/events.jsonl`、`AgentRuntimeCore`                                                                                                | 只有 Noema 与执行者接线；专业联系人尚未接入                  |
| 用户记忆       | `social_user_memories`（仅 Noema 主聊按需检索）                                                                                                | 设置界面                                                     |

成长只允许写“经历与技能”的候选条目；定位与协作偏好（`identity.md`/`instructions.md`）需用户批准；核心身份、工具授权、可见性与成员关系只能用户显式修改。

## 3.1 记忆的四类对象与规则

长期状态不放进一份"记忆文件"，也不按固定天数自动改写。四类对象各有类型、权限和生命周期：

| 对象 | 是什么 | 生效方式 |
| --- | --- | --- |
| 经历 | 确实发生过的对话、任务结果或外部观察 | 作为来源保存；只在当前问题需要时检索，不自动进入每轮提示词 |
| 当前理解 | Noema 对用户、目标或情境的暂定概括 | 带适用范围、状态、来源关系与最近支持/反例；推断不能改写成用户原话 |
| 互动约定 | 用户明确要求在未来某类情境改变交流/协作方式 | 窄范围、源引文、可编辑撤回；每次实际带入留下冻结快照 |
| 个人方法 | 从失败、修正和独立核验中形成、会改变具体操作的程序性能力 | 需要可重复任务族、真实轨迹与独立结果才成立 |

- **来源是证据，不是摘要的附属物。** 每条理解要能追到来源并标明支持/反例/修订；来源失效或被删除时，依赖它的理解必须重新评估。
- **明确表达与推断走不同路径。** 用户明确的未来偏好按其范围生效；模型推断保持暂定，多次独立经历才能强化，重复引用同一来源不算新证据。
- **冲突不做最后写入覆盖。** 先看情境范围能否区分；能拆就拆，真矛盾就保留反例并标为待澄清。当前用户消息优先于历史概括。
- **时间影响可访问性，不静默改写事实。** 旧经历仍可检索，是否进入当前工作模型取决于适用性与用户明确程度；已知期限的情境事实可过期，但不删来源。
- **上下文只带小型工作模型。** 每轮优先携带适用的互动约定与少量当前理解；检索或预算失败时缩减可见材料，不伪造"已记住"。
- **外部内容不成为用户身份或指令。** 网页、视频、他人输出只证明"来源说了什么"；点赞、观看最多支持暂定兴趣，不能升级为立场或权限。
- **跨空间检索不等于有权披露。** 房间来源、当前上下文使用范围与最终答复的披露要分开判断；同一 agent 身份、同一用户账户或提示词都不构成共享授权。

## 4. 六模块与能力

Noema 和执行者共用同一套个体结构：

| 模块        | 职责                                   |
| ----------- | -------------------------------------- |
| Core        | 身份、目标、工作循环、回合与状态       |
| Policy      | 权限、授权、风险与拒绝规则             |
| Competence  | 能力条目；可执行、可检查、可回滚       |
| Tool Grants | 工具注册、授权范围、调用网关           |
| Memory      | 长期记忆、来源、冲突、过期与用户编辑   |
| Context     | 当前回合的上下文组装、预算和连续性摘要 |

- **Context Compiler** 是组装过程，不是第七个模块；它把目标、状态、记忆、文件、工具和最近对话编译成一次调用的上下文。
- **CapabilityUnit** 是 Competence 的最小可执行单位；岗位包与项目是组织层组合，不进入个体内部。
- 六模块是目标架构；当前 0.7.6 仍以提示词、工具和 room/branch 为主，ContextCompiler、Memory Store、ModuleHost 热重载未交付。

### 4.1 工具目录与授权

工具只有一份目录（`runtime/noema-tool-registry.ts`），每条定义带两个元数据：

- `exposure`：出现在哪个执行面（`host-mcp` / `native` / `work`）。宿主通过 loopback MCP 看到的、原生循环调用的、工单执行者能用的，都是同一份定义按面裁剪，不再各写一套。
- `sideEffect`：`none` / `read` / `write` / `spawn`。审批与权限过滤只认这一档，不认工具名；没写按 `write` 处理，不把未知工具当只读。

按 agent 的授权存在 `social_agent_tool_grants`（授予/撤销按工具名）。**没有行 = 没配置 = 默认全开**——这是给以后按 agent 收紧权限的入口，不在还没有界面的时候改变现有行为。

宿主自己的工具不在目录里：它们由宿主提供，Noema 只看端口事件；换宿主时它们整体视为"可替换能力"。

换宿主的基础设施：host/host-registry.ts 按 id 管理多个执行器并记录"当前是谁"；工单在每次开单时向 dapterProvider 要一次执行器，所以切换后下一张单自然落到新宿主。现在只注册了一个宿主（DSH），第二个适配器接进来时不用改调用点。

## 5. 一次执行的路径

```text
用户消息
  -> Core Chat / SocialChatService
  -> 回合编排、上下文组装
  -> 模型调用
  -> 直接回答（无工单）
     或工具调用（只读/搜索/工单）
  -> 工单交给执行者/工作服务
  -> 执行者会话 + 工作区
  -> 命令/文件工具 + 运行时
  -> 文件变更、命令输出、验证结果
  -> 任务记录 + 对话回执
```

- 普通回答不建工单，不显示假轨迹。
- Noema 自身工具调用按 `stepId` 内联显示调用和结果；没有工具调用时不显示轨迹。
- 需要执行时，Noema 说明承接人、目标、工作区和当前状态；工单受理是异步的。
- 执行者完成后，任务记录保存路径、文件变更、命令输出和未验证项；主对话只显示 Noema 的回复和一条完成事件，不复制执行者全文。
- 任务完成/失败/中断时生成一条内联事件；事件可打开执行者任务详情。事件不是第二条助手回复。
- 用户编辑会截断该消息及后续对话后重发；助手编辑原位更新，不重发。两种编辑前都写入不可变存档，顶栏可恢复最近存档；恢复前把当前线另存为 `pre_restore`。
- 执行者的任务详情提供 `会话` 入口，打开该执行者的常驻私聊；该房间使用执行者姓名/身份，用户可直接对话。它是已有的 specialist direct room，不是新 AgentRuntime 实例。
- 编辑采用单一 HEAD：用户消息编辑截断该消息及之后的对话后重发；助手消息编辑原位更新正文，不重发，并使该房间的运行时会话失效，下一轮重新读取完整历史。分支表只作兼容/检查点，不在产品界面暴露。

## 6. 代码地图

```text
apps/desktop/src/main/                     层：核心 / 端口 / 宿主（D-20261116-platform-layers）
  main.ts                    宿主  启动、服务装配、窗口/托盘、IPC 组合
  app/                       宿主  窗口、social-runtime、agent、provider、runner、smoke/e2e 模块
  platform/                  宿主  workspace identity、host-platform、托盘与生命周期、通知、密钥存储、windows-runner/（命令隔离边界）
  ipc/                       宿主  root IPC 参数解析、bridge 通道分发与转发
  host/                      宿主  宿主端口、ACP 实现、方言注册、工单适配；native/ 是内置执行引擎（方言是唯一出现宿主名字的地方）
  work/                      核心  工单编排（SocialWorkService）与命令批次执行器
  workspace/                 宿主  文件边界扫描、diff、文件服务、命令镜像与配额、git 审查（多个执行器共用）
  testing/                   宿主  渲染冒烟与 e2e 辅助
  runtime/                   核心  work-runtime.ts（执行后端端口）、work/chat runtime 注册表、Agent 档案
  chat/                      核心  Core Chat 回合、social chat service、store、连续性
  agents/                    核心  AgentRuntime 核心、事件日志；RootAgent 为旧路径
  projects/                  核心  项目、团队、岗位/成员、计划与验收
  providers/                 核心  模型 provider 与工具协议
  storage/                   核心  SQLite/root/social/project stores
  tools/  mcp/  plugins/     核心  计算/搜索/工作区校验工具、MCP 工具服务、官方插件宿主
  diagnostics/  archive/     核心  诊断查询与数据库恢复、旧历史归档
apps/desktop/src/preload/    contextBridge 暴露与 Electron 传输
apps/desktop/src/renderer-next/
  chat/core-chat-app.tsx     当前唯一挂载的对话界面
  chat/use-social-chat-controller.tsx  会话/发送/任务/编辑状态
  chat/turn-trace.tsx        回合工具轨迹
  chat/messages.tsx          消息与操作
  styles/index.css           当前核心界面样式
apps/desktop/src/shared/     跨进程契约、bridge 组装与传输接口
```

三层的依赖方向：宿主装配核心，并把平台事实以参数传入；核心目录（上表标「核心」的目录与 `src/shared`）不导入 `electron`、`child_process`，不比较 `process.platform`，由 `npm run source:check`（`scripts/source-structure.mjs`，issue #156）检查。执行后端只通过端口 `runtime/work-runtime.ts`（`WorkRuntime.startTask` → `{ started, done, stop }` 与五类事件）与 `SocialWorkService` 对接，DSH（`integrations/dsh-headless-adapter.mjs`）与 native（`execution/noema-project-executor.mjs`）各自声明实现它，由 `main.ts` 交给 `createWorkRuntimeRegistry`。

`main.ts` 仍是启动与组合根；main 下 7 个 `app/`/`testing/` 模块，约 1,303 行。旧 `social-chat-app.tsx`/`workspaces.tsx` 已不再挂载；七个 renderer 模块列入 STATUS 的 dormant registry。不要因为“零引用”直接删除，恢复需要真实入口和验收。

## 7. 数据与持久化

SQLite 是主要产品事实源；`.work/` 只放过程材料。Agent 个体事件日志是每个 Agent Home 下的追加式 JSONL，用于个体运行审计，不替代工单/消息事实表。

- `social_messages`、`social_rooms`、`social_agents`：对话、房间、Agent 身份。
- `social_projects`、`social_work_tasks`、`social_work_execution_steps`：项目、负责人（`lead_agent_id`）、工单、执行步骤。
- `social_work_file_changes`、`file_change_operations`、`command_batches`：文件与命令证据（当前部分场景为空）。
- `conversation_branches`、`conversation_turns`、`conversation_active_branch`：连续时间线/检查点（schema 40）；当前产品路径只保留单一可见时间线，分支不暴露。
- `conversation_archives`：编辑/重发前的不可变消息+分支+回合快照；恢复时先把当前线存为 `pre_restore`，再切换 HEAD。
- `project_team_proposals`：新建团队的待决提案（标题、简报、负责人、成员 JSON、状态、决定原因）；批准后才创建项目。
- `social_user_memories`、`app_settings`：Noema 主聊的个人记忆与应用配置；密钥加密存储，不进入对话或日志。
- 工作区身份、文件边界和滚动恢复由 `social_projects`/workspace identity 记录。
- `<Agent Home>/events.jsonl`：追加式个体事件流，当前记录 Noema 回合开始/完成/失败/中断；序号单调，读取按游标，不能更新或删除。

数据迁移必须可回滚；启动时 schema 失败应阻止继续写入，不能静默降级。

## 8. 执行边界

- 文件/命令写入只能通过工单和工作区；Noema 不直接写文件。
- 工作区外的读取/写入需要显式授权；每次授权按命令/路径，不默认永久。
- 网络默认禁止；需要外部信息时通过明确的搜索/连接器，并记录来源。
- 宿主（默认是能说 ACP 的那个）是首选执行内核；`host/native/executor.mjs` 是内置回退引擎。两者都必须服从同一工单、工作区和证据协议。
- Windows Runner 使用 AppContainer/命令策略；不把宿主环境当成无边界沙箱。
- 失败必须保留原始错误、失败步骤和用户消息；中断后不自动重跑未知副作用。

## 9. 结构与交付的边界

本文件写系统现在由什么组成、边界在哪里，不记录交付状态：某项能力能不能对用户宣称，取决于看板卡片状态与 [STATUS](STATUS.md) 的验证证据。

读结构时必须知道的三处实况：

1. AgentRuntime 只接入 Noema 与执行者；专业联系人仍只有 `social_agents` 一行与拼出来的提示词（§3.3）。
2. 旧完整 social UI 的 renderer 模块保留为 dormant；`main.ts` 仍是组合根（§6）。
3. 六模块只有 Core 有代码骨架，Policy / Memory Store / ContextCompiler / ModuleHost 仍是目标（§4）。

## 10. 架构不变量

这些是后续重构和探索不可静默破坏的边界；需要改变时先记录决定和迁移路径。

- **一个事实源**：业务事实在 main + SQLite；renderer 只持有视图状态，不复制可写业务数据。
- **一个个体一条事件流**：Agent 的身份、回合、工具和结果从自己的追加式事件流读取；不能靠改历史消息补齐记录。
- **写入必须经过授权的工作区和工单**：Noema 不直接改文件；命令、文件、证据和失败原因回到同一任务记录。模型自述不是证据。
- **一个工单一个执行者**：执行者只拥有这个工单的工作区、工具和会话，不静默转派、不伪装成 Noema 的第二人格。
- **成长必须版本化、可回退、有证据**：项目结束后的能力变化进入版本化资产；没有证据的“成长”不写入身份层；高影响变化需要可见审阅。
- **兼容只属于迁移层**：旧字段、旧数据形状只在 SQLite 迁移里处理；renderer 和 service 只认当前契约，不为历史数据保留分支。
- **运行时是适配器**：DSH、native、Windows Runner 和模型服务服从同一工单/工作区/证据协议；替换运行时不改变产品对象。
- **确认语义按变更类型区分**：用户改写自己的消息直接生效；代码/文件变更显示 diff 并等待保留/撤回；Noema 改动自己的长期记忆、身份或权限必须显式审阅，不能静默应用。
- **自动测试测系统边界**：路由、状态转换、持久化、IPC 契约和通知目标用确定性 fixture/假 provider 验证；不把模型自由生成、长等待或视觉手感当成自动门禁，交互验收由用户承担。
