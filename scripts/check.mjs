// 检查链入口：`npm run check` 跑里程碑，CI 跑同一条链；提交前只跑文档门。
// 这里只登记步骤，判定在各自的脚本里。

import { execFileSync, execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const nodeStep = (script, args = []) => ({ kind: "node", script, args });
const npmStep = (name) => ({ kind: "npm", name });

export const PROFILES = {
  commit: [nodeStep("scripts/maintenance.mjs", ["precommit"])],
  milestone: [
    nodeStep("scripts/workspace.mjs", ["check"]),
    nodeStep("scripts/branches.mjs", ["check"]),
    nodeStep("scripts/maintenance.mjs", ["docs"]),
    nodeStep("scripts/figure.mjs", ["check"]),
    nodeStep("scripts/source-structure.mjs"),
    npmStep("lint"),
    npmStep("typecheck"),
    npmStep("tools:test"),
    npmStep("test"),
  ],
};
PROFILES.ci = PROFILES.milestone;

export function profileNames() {
  return Object.keys(PROFILES);
}

function label(step) {
  return step.kind === "node" ? step.script : `npm run ${step.name}`;
}

function run(step) {
  if (step.kind === "node") {
    execFileSync(process.execPath, [step.script, ...step.args], {
      cwd: root,
      stdio: "inherit",
      env: process.env,
    });
    return;
  }
  execSync(`npm run ${step.name} --silent`, { cwd: root, stdio: "inherit", env: process.env });
}

export function profileScripts(name) {
  return (PROFILES[name] ?? []).filter((step) => step.kind === "node").map((step) => step.script);
}

export function main(argv = process.argv.slice(2)) {
  const name = argv[0];
  const steps = PROFILES[name];
  if (!steps) {
    console.error(`用法：check.mjs <${profileNames().join("|")}>`);
    return 2;
  }
  for (const step of steps) {
    console.log(`check: ${label(step)}`);
    run(step);
  }
  console.log(`check: ${name} OK`);
  return 0;
}

if (process.argv[1] && process.argv[1].endsWith("check.mjs")) {
  process.exitCode = main();
}