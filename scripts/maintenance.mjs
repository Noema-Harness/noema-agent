// 文档门与提交门：只回答「文档与仓库是否自洽」。
// 入口：`npm run docs:check`、`npm run check`（里程碑）、`.githooks/pre-commit`。

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { resolveGitExecutable } from "./git-exec.mjs";

const DOCS_PREFIX = "docs/";
const PRODUCT_CODE_PREFIX = "apps/desktop/src/";

export function localToday(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function readText(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function readJson(file) {
  const text = readText(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function markdownFilesUnder(directory) {
  const files = [];
  const walk = (current) => {
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".md")) files.push(full);
    }
  };
  walk(directory);
  return files;
}

function runGit(root, args) {
  try {
    const text = execFileSync(resolveGitExecutable(), args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 32 * 1024 * 1024,
    });
    return { ok: true, text };
  } catch (error) {
    return { ok: false, text: error?.stdout ?? "" };
  }
}

function stagedPaths(root, git) {
  const result = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR"]);
  if (!result.ok) return [];
  return result.text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replaceAll("\\", "/"));
}

/** 提交门只播报这次改了什么，不代替人判断。 */
export function changeSummary(staged) {
  if (!staged.length) return null;
  const behavior = staged.filter((name) => name.startsWith(PRODUCT_CODE_PREFIX));
  const tooling = staged.filter((name) => name.startsWith("scripts/") || name.startsWith(".github/"));
  const rest = staged.filter((name) => !behavior.includes(name) && !tooling.includes(name));
  const parts = [];
  if (behavior.length) parts.push(`产品行为 ${behavior.length} 个文件`);
  if (tooling.length) parts.push(`检查/工作流 ${tooling.length} 个文件`);
  if (rest.length) parts.push(`文档/测试/其他 ${rest.length} 个文件`);
  return `本次改动：${parts.join("、")}`;
}

export function checkDocuments(root, git) {
  const errors = [];
  const notices = [];
  const config = readJson(path.join(root, "scripts", "workspace.config.json")) ?? {};
  const registered = config.currentDocuments ?? [];
  const inCi = Boolean(process.env.CI);
  for (const name of registered) {
    const text = readText(path.join(root, name));
    if (text === null) {
      errors.push(`缺少登记的文档：${name}`);
      continue;
    }
    if (!name.startsWith(DOCS_PREFIX)) continue;
    for (const header of ["Authority:", "Update when:", "Does not own:"]) {
      if (!new RegExp(`^${header}`, "mu").test(text)) {
        errors.push(`${name} 缺少文档头 ${header}（所有权/更新条件/不拥有什么）`);
      }
    }
  }
  const allowed = new Set(registered);
  for (const file of markdownFilesUnder(path.join(root, "docs"))) {
    const name = path.relative(root, file).replaceAll("\\", "/");
    if (!allowed.has(name)) {
      errors.push(`docs/ 出现未登记文档 ${name}；一个事实一个权威源，合并或删除后再提交`);
    }
  }

  const packageVersion = readJson(path.join(root, "package.json"))?.version;
  const desktopVersion = readJson(path.join(root, "apps", "desktop", "package.json"))?.version;
  if (packageVersion !== desktopVersion) {
    errors.push(
      `版本不一致：package.json ${packageVersion}，apps/desktop/package.json ${desktopVersion}`,
    );
  }
  const status = readText(path.join(root, "docs", "STATUS.md")) ?? "";
  const recordedVersion = /源码版本：`([^`]+)`/u.exec(status)?.[1];
  if (!recordedVersion) errors.push("docs/STATUS.md 缺少「源码版本：`x.y.z`」");
  else if (recordedVersion !== packageVersion) {
    errors.push(
      `docs/STATUS.md 源码版本 ${recordedVersion} 与 package.json ${packageVersion} 不一致`,
    );
  }
  const baseline = /当前源码基线：`([0-9a-f]{7,40})/u.exec(status)?.[1];
  if (!baseline) errors.push("docs/STATUS.md 缺少「当前源码基线：`<sha>`」");
  else if (!git(["merge-base", "--is-ancestor", baseline, "HEAD"]).ok) {
    errors.push(`docs/STATUS.md 基线 ${baseline} 不是 HEAD 的祖先：基线写错或仓库被重写`);
  }
  if (!/最后更新：\d{4}-\d{2}-\d{2}/u.test(status)) {
    errors.push("docs/STATUS.md 缺少「最后更新：YYYY-MM-DD」");
  }

  if (inCi) {
    notices.push("CI 环境不检查本地提交钩子：协作方不需要安装 core.hooksPath");
  } else {
    const hooksPath = git(["config", "--get", "core.hooksPath"]).text.trim();
    if (hooksPath !== ".githooks") {
      errors.push(
        `git core.hooksPath 是「${hooksPath || "(未设置)"}」，提交前检查未安装；执行：git config core.hooksPath .githooks`,
      );
    }
  }
  if (!fs.existsSync(path.join(root, ".githooks", "pre-commit"))) {
    errors.push("缺少 .githooks/pre-commit：提交前检查被删除");
  }

  const knownScripts = new Set(Object.keys(readJson(path.join(root, "package.json"))?.scripts ?? {}));
  const documented = ["AGENTS.md", "README.md", "CONTRIBUTING.md", "docs/OPERATIONS.md"];
  const workflowDir = path.join(root, ".github", "workflows");
  if (fs.existsSync(workflowDir)) {
    for (const entry of fs.readdirSync(workflowDir)) {
      if (entry.endsWith(".yml") || entry.endsWith(".yaml")) {
        documented.push(path.posix.join(".github", "workflows", entry));
      }
    }
  }
  for (const name of documented) {
    const text = readText(path.join(root, name));
    if (text === null) continue;
    for (const match of text.matchAll(/(?<![a-z])npm run ([a-z][a-z0-9:_-]*)/gu)) {
      const script = match[1];
      if (knownScripts.has(script)) continue;
      errors.push(`${name} 引用了不存在的脚本 npm run ${script}：改 package.json 时同步文档与 CI`);
    }
  }
  return { errors, notices };
}

export function checkPrecommit(root, options = {}) {
  const git = options.git ?? ((args) => runGit(root, args));
  const docs = checkDocuments(root, git);
  const errors = [...docs.errors];
  const notices = [...docs.notices];
  const staged = options.stagedPaths ?? stagedPaths(root, git);
  const change = changeSummary(staged);
  if (change) notices.unshift(change);
  return { errors, notices, staged };
}

export function runMaintenance(argv, root = process.cwd()) {
  const git = (args) => runGit(root, args);
  const [command] = argv;
  const report = (result, label) => {
    for (const notice of result.notices ?? []) console.log(`notice: ${notice}`);
    if (result.errors.length > 0) {
      for (const error of result.errors) console.error(`error: ${error}`);
      console.error(`${label}: 失败（${result.errors.length} 项）`);
      return 1;
    }
    console.log(`${label}: OK`);
    return 0;
  };
  if (command === "docs") return report(checkDocuments(root, git), "docs-check");
  if (command === "precommit") return report(checkPrecommit(root), "precommit-check");
  console.error("用法：maintenance.mjs <docs|precommit>");
  return 2;
}

if (process.argv[1] && process.argv[1].endsWith("maintenance.mjs")) {
  process.exitCode = runMaintenance(process.argv.slice(2));
}