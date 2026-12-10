# STATUS

Authority: 今天能用到哪、验过什么、还差什么的唯一出处。产品定位在 PRODUCT，结构在 ARCHITECTURE，命令在 OPERATIONS，维护规则在 AGENTS。
Update when: 一次交付或一次验证改变了可观察能力、证据或未验证项。
Does not own: 产品定位（PRODUCT）、结构与边界（ARCHITECTURE）、命令与失败修法（OPERATIONS）、协作与维护规则（AGENTS、CONTRIBUTING）。

最后更新：2026-12-10

## 版本与基线

- 源码版本：`0.7.6`；当前源码基线：`1ae32b6`。
- 便携构建在 `apps/desktop/out/Noema-win32-x64/Noema.exe`；安装包由 `npm run make:desktop` 产出（构建陷阱与回退见 [OPERATIONS](OPERATIONS.md)）。

## 今天能用到哪

- Noema 桌面端 0.7.6 可安装、可运行；Windows 安装包未签名；macOS/Linux 未做真机验收。
- 宿主层已立起：`main/host` 的端口、ACP 实现与方言；**主聊对话与工单执行都已走宿主端口**
  （流式文本、会话恢复、MCP 工具、三档权限、只在宿主列出的值里设模型）。
  旧的 headless 适配器已删除；native 执行器仍是回退路径。
- 会话与宿主绑定：会话记录同时存 `hostId`；换宿主时不会误 resume，而是按现有对话生成有界交接说明、
  新建会话、记一条 `host.switched`。宿主内部的压缩摘要、子会话与运行中回合不迁移。
- 仓库只留四份权威文档（本文件、PRODUCT、ARCHITECTURE、OPERATIONS）加 `AGENTS.md` 与前缀检查链；
  会话状态机、任务/发现/签收记录、治理台与治理图已移除，开发直接改、`npm run check` 过门即可。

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