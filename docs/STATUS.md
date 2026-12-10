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
- 仓库只留四份权威文档（本文件、PRODUCT、ARCHITECTURE、OPERATIONS）加 `AGENTS.md` 与前缀检查链；
  会话状态机、任务/发现/签收记录、治理台与治理图已移除，开发直接改、`npm run check` 过门即可。

## 最后一次验证（2026-12-10，精简仓库工具）

**改了什么**：删掉会话状态机（`governance/`、`scripts/state.mjs`、`work-view`、quickstart）、两套开发技能、
未被引用的脚本与治理图；检查链收敛为 `npm run check`，文档门只保留登记、文档头、版本/基线/日期、脚本引用与提交钩子。

**证据**：

- `npm run tools:test`：20/20 通过（`check` 2、`maintenance` 5、`figure` 5、`branches` 2、`workspace` 1、`collaboration` 5）。
- `npm test`（apps/desktop）：901/901 通过。
- `npm run check`：`check: milestone OK`（workspace → branches → docs → figure → source → lint → typecheck → tools:test → test）。
- `npm run figure:build`：架构图按新的 `docs/ARCHITECTURE.md` 摘要重出（html 956734 字节、png 188151 字节），`figure:check` OK。

**未验证**：

- 删掉的产品代码路径没有变化，本次只动仓库工具与文档；桌面端可运行性沿用上一轮证据。
- 界面方向仍待用户定（用户已明确此项要与模型分开讨论）。

## 最后一次全量

- `npm run check`：`check: milestone OK`；`tools:test` 20/20、`apps/desktop` 901/901、0 fail（2026-12-10，精简仓库工具后）。

## 更早的验证

- 2026-12-10：同步远端 `8fbb1fe..1ae32b6`（两轮讨论记录 + 治理文档改写），`npm run check` 901/901。
- 2026-11-21：治理模型 v5（会话 + 任务 + 发现 + 签收）落地，`npm run check` 901/901；该模型已在 2026-12-10 移除。
- 2026-11-20（三栏控制台）：`state` 15/15、`quickstart` 2/2、`work-view` 10/10；提交 `c041b5a`。
- 2026-11-19（状态化治理）：删除条目与 OpenSpec，换成讨论/执行/验收三态；901/901，提交 `10f2b2f`。
- 2026-11-18（成员经历纵切）：成员删除/墓碑/恢复与归档只读；901/901，提交 `2dfa313`。