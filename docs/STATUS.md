# STATUS

Authority: 今天能用到哪、验过什么、还差什么的唯一出处。产品定位在 PRODUCT，结构在 ARCHITECTURE，命令在 OPERATIONS，维护规则在 AGENTS。
Update when: 一次交付或一次验证改变了可观察能力、证据或未验证项。
Does not own: 产品定位（PRODUCT）、结构与边界（ARCHITECTURE）、命令与失败修法（OPERATIONS）、协作与维护规则（AGENTS、CONTRIBUTING）。

最后更新：2026-12-11

## 版本与基线

- 源码版本：`0.7.6`；当前源码基线：`293831e`。
- 便携构建在 `apps/desktop/out/Noema-win32-x64/Noema.exe`；安装包由 `npm run make:desktop` 产出（构建陷阱与回退见 [OPERATIONS](OPERATIONS.md)）。

## 今天能用到哪

- Noema 桌面端 0.7.6 可安装、可运行；Windows 安装包未签名；macOS/Linux 未做真机验收。
- 宿主层已立起：`main/host` 的端口、ACP 实现与方言；**主聊对话与工单执行都已走宿主端口**
  （流式文本、会话恢复、MCP 工具、三档权限、只在宿主列出的值里设模型）。
  旧的 headless 适配器已删除；native 执行器仍是回退路径。
- 会话与宿主绑定：会话记录同时存 `hostId`；换宿主时不会误 resume，而是按现有对话生成有界交接说明、
  新建会话、记一条 `host.switched`。宿主内部的压缩摘要、子会话与运行中回合不迁移。
- Agent 市场已可用：官方精选 8 个现实岗位条目，用户可把成员发布为分享条目；招入前必须人工审核
  （通过/拒绝/撤销），招入后记录来源条目与版本，技能与工具建议随条目带入。侧栏「市场」可打开。
- 工具层只有一份注册表：每个工具声明暴露面（`host-mcp`/`native`/`work`）与副作用
  （`none`/`read`/`write`/`spawn`）；按 Agent 的工具授权用显式撤销行（迁移 49），未配置即默认全开。
- 宿主可替换：宿主注册表按 id 管理，工单每次开单/续做经当前宿主取执行器；换宿主时主聊按现有对话
  生成有界交接（含"已经发生的变化"）并新建会话，旧宿主会话不迁移。
- MCP 服务器按账号共享安装（stdio 或 http），启用的条目注入每次宿主会话；工具授权仍按 Agent 单独给。
- 模型归宿主：开一个临时宿主会话读它自报的模型清单，界面模型列表默认就是宿主已配好的 provider；
  Noema 的模型网关是可选的第二条路——不配也能聊、能跑工单，配了会作为额外模型出现。
- 仓库只留四份权威文档（本文件、PRODUCT、ARCHITECTURE、OPERATIONS）加 `AGENTS.md` 与前缀检查链；
  会话状态机、任务/发现/签收记录、治理台与治理图已移除，开发直接改、`npm run check` 过门即可。

### 视觉语言（2026-12-12）

- 外壳：220px 导航栏（品牌标记 + 图标 + 选中态）、304px 列表、主区；窄窗口降为 64px 图标栏。
- 组件：头像（姓名首字、稳定色相）、分组卡片、状态徽标、章节标题动作、可折叠表单、标准对话框（标题/关闭/取消+主行动）。
- 对话：用户消息右对齐浅底气泡、agent 左侧无框、轨迹卡片、底部模型/模式控制与输入区。
- 设置独占主区并使用卡片分组；列表/市场/团队统一 44px 行高、hover 与键盘焦点环。

### 交互补齐（2026-12-12）

- 团队：新建、加人、移出（负责人不可直接移出）、设负责人；团队内立项需先选工作文件夹，项目复用该团队（桥 `createSocialProject` 增加 `teamId`）。
- 会议：发起、进入线程、查看参与者并加入/退出、结束时填纪要与逐条决定。
- 事项：线程补话、执行证据（步骤/文件/命令、diff 展开）、待验收可验收、已完成可回滚。
- Agent 空间：改资料、工具/技能、记忆范围、工作区绑定、发布到市场、按事项类型设权限。
- 市场：列表选条目、详情、招入、把专业成员发布到待审核、通过/拒绝。
- 设置：模型服务（Base URL/API Key 连接并刷新模型）、联网搜索密钥保存/清除、通知、审核方、工作区、MCP 开关、诊断详细、MCP 服务器增删与启停。
- 真宿主 E2E（`npm run ui:e2e-real-host`）：真实 IPC 与全新数据库里创建伙伴、建团队、发起并结束会议、市场招入并加入团队、换负责人、添加 MCP 与设置，本地通过。
- 假宿主 E2E（`npm run ui:e2e-fake-host`）覆盖：创建伙伴 → 发消息/流式回复/作者/批准 → 团队加人/移出/换负责人 → 立项 → 事项补话与验收 → 会议参与者/进入/纪要结束 → 市场招入 → 设置与 MCP 添加。
### S6 视觉与切换（2026-12-12）

- 新外壳成为默认且唯一渲染入口（`renderer-next.html`）；删除旧 `src/renderer`、`index.html` 入口与旧渲染层测试，`source:check` 入口改为 `renderer-next/app.tsx`，`renderer-next` 纳入平台/跨层规则。
- 视觉层仍是 `tokens.css` + `primitives.tsx`；对话页把执行器状态横幅移到正文顶部，列表只放对话，搜索行横排。
- 七态截图：`npm run ui:capture-states`（默认全部表面；假宿主把界面推到 ready/empty/loading/error/offline/denied）；对话页六态已核对，错误态列表与正文一致显示失败与重试。busy 只在发送瞬间出现，未单独抓图。
- 假宿主 E2E 扩展：同一轮里切团队/市场/设置并断言各自内容可见（`view-团队/市场/设置`）。
- 事项详情可补线程消息；团队页可新建团队；设置可改工作区、MCP 与诊断。团队页可加人/移出/设负责人，并在团队内立项（选择工作区、复用已有团队，桥补了 `teamId`）；会议可进入线程、结束时填纪要与逐条决定；Agent 空间可改资料、工具/技能、记忆范围与工作区，并可发布到市场；事项详情展示执行证据、可补线程消息与验收；市场是列表 + 详情 + 发布/审核；设置可管理 MCP 服务器。假宿主 E2E 覆盖创建伙伴、团队管理、立项、事项验收、会议全流程、市场、设置与 MCP。会议行内可查看参与者并加入/退出；对话列表点开即清未读，搜索命中房间/事项可直接跳转。仍缺：附件、对话内用量、命令面板。

### S5 市场/设置/搜索（2026-12-12）

- 市场列已通过条目并可招入（fork）；设置读写通知与市场审核方，显示工作区/MCP/诊断；对话列表搜索调用 `searchScoped`，命中对话/事项/会议/成员。
- 未做：条目详情页、发布/审核界面、设置其余项。

### S4 会议（2026-12-12）

- 团队页可发起会议（负责人与成员为参与者）、列出进行中的会议、结束时生成待审核事项。

### S3 团队/项目/事项/Agent 空间（2026-12-12）

- 团队页列项目与成员；项目页列事项；事项页读 `getMatterDetail`，显示线程、验收与回滚；Agent 个人空间读能力清单并按事项类型设置权限（继承/自动/送审/禁止）。
- 未做：团队/项目创建入口、事项线程输入、能力（工具/技能）编辑。

### S2 对话（进行中，2026-12-12）

- 新增 `conversation.tsx`：读 `getSocialRoom`、按 agentId 标注作者、显示消息与 traces；审批卡经 `onSocialEvent` 接入；发送走 `sendSocialMessage`。
- 控制条：模型/模式/宿主配置项经 `selectModel/selectHostMode/selectHostOption`。
- 截图：`.work/ui-next8/chat.png`（新外壳 + 对话占位/空态与控制条）。
- 未做：流式 delta 合并、假宿主 E2E、七态矩阵截图；抓图存在挂载竞态（ui-next9 回落到旧页），需在抓图脚本等待 root 挂载后再截。

### S1 外壳（2026-12-12）

- `src/renderer-next` 增加 `app.tsx`/`app.css`/`renderer-next.html`：对话列表（Noema 置顶 + 每个成员，带未读）、团队列表、导航（对话/团队/市场/设置）与空/加载/错误态。
- `window.ts` 用 `NOEMA_UI_REBUILD=1` 选择新入口；Vite 三个 HTML 入口（main/gallery/renderer-next），`vite build` 产出 `dist/renderer-next.html`。
- 截图/端到端：`NOEMA_UI_REBUILD=1 npm run ui:capture -- --surfaces chat --out .work/ui-next7` 启动完整 Electron、经桥读 social state、渲染新外壳并截图（manifest 同目录）；七态中空/加载/错误/无宿主/离线/无权限/忙碌均有分支。市场/设置仍占位。

### S0 前端基础（2026-12-12）

- 新增 `src/renderer-next`：`tokens.css`、`primitives.tsx`（Button/Field/Select/ListRow/TraceRow/ApprovalCard/Empty/Loading/Error/Dialog）、`gallery.tsx`。
- `gallery.html` 作为 Vite 第二入口；`vite build` 产出 `dist/gallery.html`（构建通过）。
- `source:check` 增加 renderer-next 门禁：primitives/gallery 之外禁止原生 select/input/button；`renderer-next` 已归类为独立层。
- 画廊构建通过；截图随 S1 抓图路径可复用，尚未单独抓。

## S0 前后端语义补齐（2026-12-12）

- 迁移 58：`social_matter_messages`；事项线程可读写并并入事项详情，桥已暴露。
- 权限按 Agent 覆盖：`capabilities.permissions` 优先于全局 `approval_policy`；未知类型/模式被拒。
- 测试数据清理：`npm run social:reset -- --db <path> --yes`，清空 social_* 与 formal_*（保留 schema 版本表）。
- 提案流程：团队/立项仍走原 proposal/decide，未生成事项记录（文档已标注）。
- store 66/66，全量 check 通过。

## 通信与权限模型确认（2026-12-12）

- 通信三原语：私聊（用户↔成员）、会议（同步决策）、事项线程（异步汇报/追问）；团队空间是结构化面板，不是聊天。
- Noema 与团队负责人各自只有一条常驻会话，负责人没有项目会话；执行者有常驻会话 + 项目会话。
- Agent 个人空间承载身份、能力、权限（自动/送审/禁止）、定位与修订快照；应用设置只存默认值。
- 团队持有多个项目；负责人团队级，不设项目负责人。
- 旧数据视为测试痕迹，不做兼容；数据兼容从发布版本开始。
- 阶段计划 S0–S6 写在 UI-CONTRACT 9.4，包含结构阶段与视觉阶段的通过标准。

## 后端语义收口与桥 v1（2026-12-12）

- 迁移 55 房间读标记；56 事项支持 rolled_back/rollback_of；57 Agent 能力字段与修订表；版本 57。
- 审核路由按事项类型（auto/user/deny），会议决定与工单事项都走策略；仅用户可改。
- 团队 CRUD、负责人、成员进出；负责人唯一并同步项目负责人。
- 事项：详情（任务/步骤/文件/命令）、验收（review→done）、回滚（change 事项 + rolled_back）、1 事项 : N 工单。
- Agent 能力编辑（工具/技能/MCP/记忆/工作区/模型偏好）与修订快照。
- 市场条目详情；招入与邀请分离；搜索按对话/事项/会议/成员；设置白名单读写。
- UI-CONTRACT 第 11 节全部标为“已具备”；store 65/65、全量 check 通过。
- 未做：工作区文件级快照/恢复（D18 的执行层）、设置项的界面接线、团队/立项提案走审核策略。

## 前端 P0 审计（2026-12-11）

- 已按 `UI-CONTRACT` 9.4 完成 P0：抓取 chat/team/projects/members/market/settings/chat-narrow 七个表面，逐项对照契约，产出 20 条差距（IA 重复入口、缺会议/事项/命令/用量、裸控件、状态缺失、文案漂移）。
- 差距表与截图在 `.work/ui-rebuild/`（不入库）；P1–P5 的范围已按差距表切好。
- 基础设施修复：`scripts/capture-ui.mjs` 增加 `--disable-gpu` 与 Chromium 级 `--user-data-dir`，用户正在运行 Noema 时也能重复抓图。
- 结论：现有界面仍是“对话/团队/项目/成员”四平级入口，重建必须按 P1 外壳起步，不能先改聊天页。

## 后端改造进度（2026-12-11）

已落地：

- 作者归属：`renderChatTask` 按 `agentId`/`senderName` 标注，成员回复不再被当成 Noema。
- 迁移 51：`social_meetings`、`social_meeting_participants`、`social_decisions`、`formal_matters`；`SOCIAL_SCHEMA_VERSION = 51`。
- store：`createMeeting/getMeeting/listMeetings/endMeeting`、`createMatter/getMatter/listMatters/reviewMatter`；会议结束时按决定生成 `pending_review` 事项。
- 测试：store 65/65（会议、事项、团队、审核路由、未读、能力、搜索、设置）；全量 check 通过。

后端已收口（2026-12-11）：

- 作者：`agent_id` 为作者、`getContext` 带 `authorName`；`sender_agent_id` 仅表示转发来源，不再当作作者。
- 会议：`createMeeting/endMeeting/joinMeeting/leaveMeeting` + `meeting_status` 通知 + 结束生成待审事项；服务与 IPC 已接。
- 项目：插入/更新触发器要求 `team_id` 非空；项目负责人由团队负责人派生。
- 事项：`social_work_tasks.matter_id`，创建即生成 assignment 事项，完成/失败同步状态。
- rooms.kind：迁移 53 重建，允许 `meeting`；`group` 仅作内部共享上下文，不再作为聊天表面。

## 组织模型修订（2026-12-11，用户裁决）

- 层级：用户与 Noema 在决策层；团队常驻；项目属于团队；成员（agent）是原子执行单位，**不必属于团队**。
- 项目负责人取消：团队负责人默认是其所有项目的负责人；界面不再有项目负责人选择器。
- 常驻群聊取消，改为**会议**：负责人发起，参与 agent 在各自工具轨迹里显示"讨论中"，用户可随时进入/离开，不需要邀请用户；会议结束后 Noema 建立**事项**，状态待用户审核，确认后才发出。
- 正式行为统一叫**事项**（立项/指派/里程碑/验收/变更/决定），工单只是 type=assignment；对话先于事项，事项回指来源对话或会议。
- 对话窗口唯一：每个成员一条私聊，作者显式区分用户/Noema/该成员；`renderChatTask` 已按 `agentId/senderName/authorName` 标注（`0ba9e7b`）。
- 文档已改：PRODUCT 组织规则、ARCHITECTURE 3.1、UI-CONTRACT 的对象/表面矩阵。

**已完成（后端）**：迁移 51–57（会议/决定/事项表、工单 matter_id、rooms 支持 meeting、项目必须归属团队且负责人由团队派生）、会议状态通知与 join/leave、事项审核、作者标注与上下文作者名。**未落地只剩前端 IA**（对话并行入口、团队页内项目、会议与事项的界面）。

## 已查清：宿主只报官方 provider 的原因（2026-12-11）

- 模型目录来自 profile 的 `llm-pi-ai.providers` 配置：官方 deepseek 来自 base 插件，自定义 provider（百度千帆、内网 openai-compatible 等）只存在于 `desktop` profile 的 patch 里。
- Noema 启动的 `acp` profile 没有这份配置，所以 `llm.listProviders()` 只有官方两条。把同一段 `llm-pi-ai` provider 配置复制进 `~/.dsh/profiles/acp/cordis.patch.yml`（原文件备份为 `.bak-20261211`）后，宿主自报的目录里出现了 `baiduqianfan`、`a`、`a12312` 的模型。
- 结论：应用不需要也不应该自带模型清单；缺的是**宿主 profile 的 provider 配置**。这类配置归宿主，应用只读。

## 待办：附着到已运行的宿主（2026-12-11 探查结论）

- DSH 的模型目录是 `session/new` 的 `configOptions`，由 `dsh-acp` 用 `llm.listProviders()` × `llm.listModels()` 生成；它属于**具体 profile**。
- 用户配好的 provider 在由桌面应用独占的 `desktop` profile 里，CLI 启动被拒：
  `error: profile "desktop" is managed exclusively by the Electron application`。
- 因此自起 `--profile acp` 永远看不到这些 provider。正确方向是附着到已运行宿主；
  DSH 暴露的是 `/api` 上的 Typert RPC（`@deepseek-ai/dsh-api-gateway/client`），
  未认证请求返回 401，需要配对凭据。拿到凭据前不改现有 ACP 路径。

## 最后一次验证（2026-12-11，Agent 市场、统一工具层与宿主切换）

**改了什么**：

- 模型来源改为宿主优先：`HostAdapter.models()` 开临时会话读宿主配置项，`RootAgent.refreshModels()` 把宿主模型与（可选的）Noema 网关模型合并；工单适配器在没有网关凭据时不再拒启，也不往宿主塞 `config`/`NOEMA_MODEL_API_KEY`。
- 迁移 50 删除岗位库（`job_templates`、`social_agents.job_template_id/version`），新建
  `social_marketplace_listings`（官方/用户、待审/通过/拒绝/撤销、随附技能与工具建议）与
  `social_mcp_servers`（stdio/http、启用开关）；`social_agents` 增加 `origin_listing_id/origin_version`。
- `social-chat-store`：市场列表/详情/发布/审核/撤销/招入；MCP 服务器增删改查；招入时写入来源、技能资产与工具授权。
- 服务与 IPC：`socialMarketplaceList/Queue/Fork/Publish/Review/Revoke` 六个通道；桥与契约同步；
  市场状态变化发 `social-state-changed`。
- 渲染：`renderer/chat/market-view.tsx` + 侧栏「市场」；官方精选、用户分享、待审核、发布成员四段。
- 工具注册表（`runtime/noema-tool-registry.ts`）：工具声明 `exposure` 与 `sideEffect`，`listForAgent`
  按授权过滤；迁移 49 存显式撤销行。
- 宿主注册表（`host/host-registry.ts`）+ 工单经 `adapterProvider` 取当前宿主；交接说明保留最早目标、
  加"已经发生的变化"；`host.switched` 区分有无工具。
- 共享 MCP 注入：`dsh-chat-runtime` 的服务器描述支持 stdio/http，Noema 自己的工具服务器与账号级
  MCP 一起递给宿主；`main.ts` 每次构造 runtime 时读启用的服务器。

**证据**：

- `node --test test/main/chat/social-chat-store.test.mjs` **56/56**：含市场发布→审核→招入、撤销后不可招入、
  MCP 服务器增删改查与非法地址拒绝、轨迹 upsert。
- `node --test test/main/runtime/dsh-chat-runtime.test.mjs` **13/13**；`host-handoff.test.mjs` **6/6**；
  `host-registry.test.mjs` **3/3**；`host/work.test.mjs` 9/9；`test/main/work/social-work-service.test.mjs` **44/44**。
- `npm run ui:capture -- --surfaces market`：真实 Electron 渲染出市场页（1240×860，8 张官方卡片，招入按钮），
  截图在 `apps/desktop/.work/ui-market/market.png`，已目视确认布局与文案。
- `npm run typecheck` 通过；`npm run check` 见「最后一次全量」。

**未验证 / 已知缺口**：

- 市场页的点击路径（招入、审核）由 store/服务/桥测试覆盖，未在真机 GUI 里逐键点过。
- 审核目前是本地单账号的维护者动作，没有多用户权限模型；条目详情页、技能分享前的脱敏预览未做。
- 共享 MCP 注入已接进 runtime，但未用真宿主跑过带 MCP 的回合（假模型 e2e 不带 MCP）。
- 宿主模型清单来自临时会话的 `session/new`；宿主 provider 本身没配好时，清单可能为空，界面会提示先配执行器。
- 官方条目是播种的 8 条，条目编辑与版本号递增的界面未做。

## 最后一次验证（2026-12-10，主聊改走宿主端口）

**改了什么**：`runtime/dsh-chat-runtime.ts` 不再用 headless 适配器，改成走 `main/host` 端口
（`open`/`resume` + `prompt` + 结构化事件）；模型只在宿主列出的配置项里设，列不出来就用宿主默认，
不再把 Noema 的模型名硬塞给宿主；`main.ts` 通过 `firstHost()` 拿默认宿主，产品代码不写宿主名字。

**证据**：

- `node --test test/main/runtime/dsh-chat-runtime.test.mjs` **8/8**：开会话、流式文本、按 id 恢复、
  只发下一轮用户话、MCP 工具以 http 形态递入、宿主未完成时 fail closed、无模型拒绝启动、
  模型匹配宿主值才设（不匹配不设）。
- `node --test test/main/host/*.test.mjs` **13/13**：含会话自报配置项与设置后的回读。
- `node --test test/main/runtime/host-handoff.test.mjs` **3/3**：交接说明带"从哪个宿主换到哪个"、
  角色标签、工作区，长度有界且保留最新轮次，未知宿主不编名字。
- 换宿主路径：`test/main/runtime/dsh-chat-runtime.test.mjs` 覆盖"绑定不属于当前宿主时不 resume、
  改走交接重建并上报 switch"。
- `node --test test/main/host/dsh-dialect.test.mjs` **3/3**：模型补丁只接 `noema-model` 路由；
  缺模型或缺网关就返回空补丁（宿主用默认）；`file://`、非 URL、超长模型名拒绝。
- 真 DSH 实测补丁：启动后模型选项多出 `["noema-model","deepseek-v4-flash"]`，
  `session/set_config_option` 可选中它（currentValue 变为该值）。
- `node --test test/main/runtime/host-diagnostics.test.mjs` **4/4**：工具分类按宿主报的
  `toolKind`（execute→command、edit→write…）而不是工具名字符串；工具与回合诊断字段有界；
  只有 accepted 记成 completed。主聊现在会写 `host.tool.started/completed`、`host.turn.completed/failed`。
- `node --test test/main/chat/social-chat-store.test.mjs` **53/53**：新增一条用例——回复的执行轨迹
  按 `key` 原地更新（同一工具的开始/完成是一行），快照里能读回，非法 kind/status 直接拒绝。
- `npm run host:smoke`：真 DSH 握手 OK；真 DSH 的 `session/new` 确实自报 `model`
  （`["deepseek-official","deepseek-v4-flash"]` 等三条）与 `reasoning_effort` 两个配置项。
- **真宿主跑通一轮对话**：按端口开会话、选 `["deepseek-account","deepseek-flash"]`、
  发「请只回复两个字符：OK」，回合 `accepted`、`stopReason: end_turn`、文本 `"OK"`。
  同一路径下未选可用路由时，宿主明确报「no API key for provider route "deepseek-official"」——错误清楚，不会静默。
- `npm run check`：见「最后一次全量」。

## 最后一次验证（2026-12-10，工单执行也切到宿主端口）

**改了什么**：`host/work.ts` 实现 `WorkRuntime.startTask`（`open/resume` + `prompt` + 端口事件），
`app/agent-runtime.ts` 改用它；`integrations/dsh-headless-adapter.mjs`（1,275 行）与其测试整段删除；
`scripts/host-fake-model-e2e.mjs` 取代旧的适配器 e2e，跑在端口上。

**证据**：

- `node --test test/main/host/work.test.mjs` **9/9**：开会话/流式文本/完成、read-only 档不透传执行权限、
  工具调用与文件事件（`effectStatus: applied`）、重复工具调用触发 `dsh_tool_loop`、中断无 errorCode、
  HTTP 401 归 `dsh_provider_rejected`、无凭据拒启、限流/超限分类、工具名到类别。
- `npm run e2e:host-fake-model`（真宿主 + 本地假模型，无模型额度）四项全过：
  `ls` 读到工作区、工作区内建文件成功、read-only 拒绝写、workspace-write 拒绝写到用户主目录。
- `npm run check` **913/913**，`check: milestone OK`。

**未验证 / 已知缺口**：

- token usage：宿主在 `session/prompt` 响应里报告 usage 时（ACP 实验字段），端口带出
  `HostTurn.usage`。主聊把它记进 `model_usage_records`（`providerHost` 记宿主 id 或 `host`，
  缓存/思考字段各自映射）；工单执行也记（`operation: 'work_ticket'`，`interactionId` 是 taskId）。
  宿主不报告就没有行，不补数字；一次 run 跨多回合时按回合各记一条，不合并成总数。
- `tool-result` 的 `effectStatus` 只在收到 diff 时是 `applied`，否则 `unknown`（不再按参数猜）。
- 真宿主下的完整模型回合并未在工单路径实跑（会花额度）；假模型 e2e 已覆盖执行与沙箱。
- `execution/` 已拆空：Windows Runner 归 `platform/windows-runner/`，命令镜像/文件服务/git 审查归
  `workspace/`，工单编排归 `work/`，内置引擎归 `host/native/`；死模块 `project-command-sandbox` 已删除。
- 换宿主：交接说明按时间顺序、先保留最早的目标消息、每条消息单独截断，并把「已经发生的变化」（工单 id/状态/文件改动/命令批次）放在对话之前；新执行器没有 MCP 工具通道时，host.switched 的 reason 记成 host-changed-without-tools（界面还没有提示条）。工单执行者在每次开单时按当前宿主解析（dapterProvider），但宿主注册表现只有 DSH 一个适配器；跨宿主的 checkpoint 续做、pending intent、模型路由回退仍未实现。
- 界面观感可复现验证：
pm run ui:capture 逐个界面截图并写 manifest。2026-12-11 本机跑过 chat / team / projects / members / settings / chat-narrow 六屏，尺寸与文案都对；设置对话框、窄窗口布局亲眼确认过。诊断面板与工单检查器（需要种子数据）还没有截图入口。- 界面方向仍待用户定（用户已明确此项要与模型分开讨论）。

## 最后一次全量

- `npm run check`：`check: milestone OK`；`tools:test` 20/20、`apps/desktop` 901/901、0 fail（2026-12-10，精简仓库工具后）。

## 更早的验证

- 2026-12-10：同步远端 `8fbb1fe..1ae32b6`（两轮讨论记录 + 治理文档改写），`npm run check` 901/901。
- 2026-11-21：治理模型 v5（会话 + 任务 + 发现 + 签收）落地，`npm run check` 901/901；该模型已在 2026-12-10 移除。
- 2026-11-20（三栏控制台）：`state` 15/15、`quickstart` 2/2、`work-view` 10/10；提交 `c041b5a`。
- 2026-11-19（状态化治理）：删除条目与 OpenSpec，换成讨论/执行/验收三态；901/901，提交 `10f2b2f`。
- 2026-11-18（成员经历纵切）：成员删除/墓碑/恢复与归档只读；901/901，提交 `2dfa313`。