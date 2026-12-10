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
- 宿主层已立起：`main/host` 的端口、ACP 实现与 `dsh` 方言；对话式场景已有测试覆盖（会话、事件、
  权限请求、回合结算、能力协商）。**执行路径尚未切换**，仍走 `integrations/` 的既有适配器。
- 仓库只留四份权威文档（本文件、PRODUCT、ARCHITECTURE、OPERATIONS）加 `AGENTS.md` 与前缀检查链；
  会话状态机、任务/发现/签收记录、治理台与治理图已移除，开发直接改、`npm run check` 过门即可。

## 最后一次验证（2026-12-10，宿主层立起）

**改了什么**：新增 `main/host`（端口、ACP 实现、`dsh` 方言、按能力选宿主的注册表），
`source:check` 增加"宿主名字只能出现在方言里"的门；产品执行路径未动。

**证据**：

- `node --test test/main/host/*.test.mjs` **12/12**：真 ACP 子进程（假 agent）跑通握手与会话、
  文本事件、权限请求（有处理器 → allow；没有 → fail closed）、能力自报优先于方言底牌、
  回合状态只认 `stopReason`、注册表按能力过滤、三档权限到宿主选项的翻译、
  设置配置项 / 按 id 恢复会话 / 列宿主会话。
- `npm run host:smoke`：真 DSH（`dsh --profile acp`）握手成功，拿到 provider 会话
  （最近一次 `5f2334ac-…`），协商结果 `mcp` stdio+http、`sessionResume`、`sessionList`；不发 prompt，不花额度。
- `npm run typecheck`、`npm run source:check` 通过；`npm run check` 见「最后一次全量」。

**未验证**：

- 真 DSH 的完整回合（prompt 与工具调用）没跑：需要 provider/model 配置与额度。
- 执行路径仍走 `integrations/`；切换（让工单和根对话都经宿主端口）是下一步。
- 界面方向仍待用户定（用户已明确此项要与模型分开讨论）。

## 最后一次全量

- `npm run check`：`check: milestone OK`；`tools:test` 20/20、`apps/desktop` 901/901、0 fail（2026-12-10，精简仓库工具后）。

## 更早的验证

- 2026-12-10：同步远端 `8fbb1fe..1ae32b6`（两轮讨论记录 + 治理文档改写），`npm run check` 901/901。
- 2026-11-21：治理模型 v5（会话 + 任务 + 发现 + 签收）落地，`npm run check` 901/901；该模型已在 2026-12-10 移除。
- 2026-11-20（三栏控制台）：`state` 15/15、`quickstart` 2/2、`work-view` 10/10；提交 `c041b5a`。
- 2026-11-19（状态化治理）：删除条目与 OpenSpec，换成讨论/执行/验收三态；901/901，提交 `10f2b2f`。
- 2026-11-18（成员经历纵切）：成员删除/墓碑/恢复与归档只读；901/901，提交 `2dfa313`。