# OPERATIONS

Authority: 环境、命令、失败修法与发布流程的唯一出处；NOC 与需求放在别的文档。
Update when: 命令、依赖、CI、发布流程或已知失败修法变化。
Does not own: 产品定位（PRODUCT）、结构与数据地图（ARCHITECTURE）、当下可用到哪（STATUS）、协作与维护规则（AGENTS、CONTRIBUTING）。

## 环境

- Windows 10/11 + PowerShell 5.1；Node 24（`>=24.21 <25`）；Electron 桌面宿主；包管理用 npm。
- 仓库一律用 UTF-8 无 BOM 的 JSON/TS/Markdown；改含中文的源码用编辑工具或临时 `.mjs` 脚本，
  不要用 PowerShell 管道重写文件（GBK 会写坏）。
- 本地提交钩子：`git config core.hooksPath .githooks`（CI 会检查这一项，缺了 `npm run docs:check` 报错）。

## 开发

- 安装依赖：`npm ci`（根目录）。
- 起桌面端：`npm run dev`；Windows 保留端口段可能占用 5173，用 `NOEMA_DEV_RENDERER_PORT=0` 换空闲端口。
- 类型检查：`npm run typecheck`；lint：`npm run lint`；单测：`npm test`。

## 检查

- `npm run docs:check`：文档登记与文档头、版本/基线/最后更新、文档里引用的脚本存在、提交钩子。
- `npm run figure:check`：架构图与 `docs/ARCHITECTURE.md` 一致；图改了先判断内容，再 `npm run figure:build`。
- `npm run source:check`：产品源码目录约定；`npm run workspace:check`：根目录与产物根登记；`npm run branches:check`：分支卫生。
- `npm run host:smoke`：用本机真宿主跑一次 ACP 握手（`initialize` → `session/new` → `close`），不发 prompt，不花模型额度；
  默认挑 `dsh`，也可 `node apps/desktop/scripts/acp-host-smoke.mjs <hostId>`。
- `npm run e2e:host-fake-model`：真宿主 + 本地假模型走一遍工单路径（`ls` 可读、工作区内可写、read-only 拒绝写、
  工作区外写入被拒）；不需要模型额度，需要宿主在 PATH 上。宿主沙箱档由方言从端口的三档权限翻译过去。
- `npm run ui:capture`：启动真实 Electron（`--no-sandbox`、应用自己的测试入口设独立 userData），
  主进程按界面清单逐个进入、`capturePage`、写 `<id>.png` 与 `manifest.json`，最后退出。
  `--surfaces chat,settings` 只截指定界面；不填即全部。清单在 `src/main/testing/ui-capture.ts`，
  加界面只在那里加一条，脚本不用改。不依赖 CDP；界面进不去或图小于 10 KB 会写进 manifest 并让命令失败。
  看界面是否真的成型、改版前后有没有塌，用这条。
- `npm run check`：里程碑全量（workspace → branches → docs → figure → source-structure → lint → typecheck → tools:test → test）。
  CI 跑同一条链，本地过 = CI 过。
- 任务超过两分钟（评测、打包、全量测试、大范围扫描）放后台作业或子代理，主进程只等结果。

### CI 是异步验证

- push 后等 CI；`verify` 真失败才看代码，`collaboration` 先看是不是动了维护者路径。

## 架构图

- 图源：`docs/ARCHITECTURE.md` → `docs/assets/noema-architecture.source.json`（产物 html/png 同目录）。
- `figure:check` 比对源文档 sha、依赖章节摘要与 candidate 摘要；章节变了要先判断图是否要改，
  确认不改用 `node scripts/figure.mjs build architecture --sections-changed "理由"` 记录判断，再提交。

## 打包与版本

- 打包：`npm run package:desktop`；安装包产物在 `.work/releases/`。
- 版本：`package.json` 与 `apps/desktop/package.json` 同步；`docs/STATUS.md` 写源码版本与基线。

## 回退

- 代码：`git revert <sha>`；数据：桌面端 SQLite 在用户 profile，升级前自动备份。

## 常见问题

| 现象                                      | 修法                                                                |
| ----------------------------------------- | ------------------------------------------------------------------- |
| `npm run check` 报根目录未登记            | 新目录要么删掉，要么登记进 `scripts/workspace.config.json`          |
| `docs:check` 报「缺少文档头」             | 补 `Authority:` / `Update when:` / `Does not own:` 三行              |
| `docs:check` 报「未登记文档」             | `docs/` 只放登记过的四份；其余内容并入对应文档                       |
| `docs:check` 报「基线不是 HEAD 的祖先」   | `docs/STATUS.md` 的基线写错或仓库被重写：写成真实提交 sha            |
| `docs:check` 报文档引用了不存在的脚本     | 改 `package.json` 时同步 AGENTS/README/CONTRIBUTING/OPERATIONS/CI    |
| `figure:check` 报「图依赖章节在出图后变化」 | 先判断图要不要改；不改就 `--sections-changed "理由"` 记录判断        |
| `npm run dev` 报 `listen EACCES ::1:5173` | 设 `NOEMA_DEV_RENDERER_PORT=0`                                       |
| 磁盘空间不足导致测试预留失败              | 清理 `.work/` 与 `%TEMP%`；C 盘至少留 2 GB                           |
| PowerShell 写文件后源码出现乱码           | 用编辑工具或 `.work/*.mjs` 重写，不要用管道 `Set-Content`            |