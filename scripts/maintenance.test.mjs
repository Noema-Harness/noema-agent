import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { changeSummary, checkDocuments, checkPrecommit, localToday } from "./maintenance.mjs";

const gitOk = (args) => {
  if (args.join(" ").includes("core.hooksPath")) return { ok: true, text: ".githooks\n" };
  if (args.join(" ").includes("merge-base")) return { ok: true, text: "" };
  return { ok: true, text: "" };
};

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "noema-maintenance-"));
}

function write(root, name, text) {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, "utf8");
}

function writeDocs(root) {
  write(
    root,
    "scripts/workspace.config.json",
    JSON.stringify({ currentDocuments: ["docs/PRODUCT.md", "docs/STATUS.md"] }),
  );
  write(root, "package.json", JSON.stringify({ version: "0.7.6" }));
  write(root, "apps/desktop/package.json", JSON.stringify({ version: "0.7.6" }));
  write(
    root,
    "docs/PRODUCT.md",
    "# PRODUCT\n\nAuthority: 产品事实。\nUpdate when: 定位变化。\nDoes not own: 结构。\n",
  );
  write(root, ".githooks/pre-commit", "#!/bin/sh\nexit 0\n");
  write(
    root,
    "docs/STATUS.md",
    "# STATUS\n\nAuthority: 现状。\nUpdate when: 每次交付。\nDoes not own: 命令。\n\n源码版本：`0.7.6`\n当前源码基线：`abcdef1`\n最后更新：2026-12-10\n",
  );
}

test("change summary counts product code, checks and the rest", () => {
  assert.equal(changeSummary([]), null);

  const summary = changeSummary([
    "apps/desktop/src/renderer/x.tsx",
    "scripts/figure.mjs",
    "docs/STATUS.md",
  ]);
  assert.match(summary, /产品行为 1 个文件/u);
  assert.match(summary, /检查\/工作流 1 个文件/u);
  assert.match(summary, /文档\/测试\/其他 1 个文件/u);
});

test("check documents reads the registered set and their headers", () => {
  const root = tempRoot();
  try {
    writeDocs(root);

    const clean = checkDocuments(root, gitOk);
    assert.deepEqual(clean.errors, []);

    write(root, "docs/PRODUCT.md", "# PRODUCT\n\n没有任何文档头。\n");
    const missingHeader = checkDocuments(root, gitOk);
    assert.ok(missingHeader.errors.some((error) => error.includes("缺少文档头 Authority:")));

    write(root, "docs/EXTRA.md", "# EXTRA\n");
    const unregistered = checkDocuments(root, gitOk);
    assert.ok(unregistered.errors.some((error) => error.includes("未登记文档 docs/EXTRA.md")));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("STATUS must carry the shipped version, a real baseline and a date", () => {
  const root = tempRoot();
  try {
    writeDocs(root);

    write(root, "docs/STATUS.md", "# STATUS\n\n最后更新：2026-12-10\n");
    const bare = checkDocuments(root, gitOk);
    assert.ok(bare.errors.some((error) => error.includes("缺少「源码版本：`x.y.z`」")));
    assert.ok(bare.errors.some((error) => error.includes("缺少「当前源码基线")));

    write(
      root,
      "docs/STATUS.md",
      "# STATUS\n\n源码版本：`0.7.6`\n当前源码基线：`abcdef1`\n最后更新：2026-12-10\n",
    );
    const unreachable = checkDocuments(root, (args) =>
      args.join(" ").includes("merge-base") ? { ok: false, text: "" } : { ok: true, text: ".githooks\n" },
    );
    assert.ok(unreachable.errors.some((error) => error.includes("不是 HEAD 的祖先")));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("precommit reports the change and the docs result", () => {
  const root = tempRoot();
  try {
    writeDocs(root);

    const result = checkPrecommit(root, {
      git: gitOk,
      stagedPaths: ["apps/desktop/src/renderer/x.tsx", "docs/STATUS.md"],
    });
    assert.deepEqual(result.errors, []);
    assert.ok(result.notices.some((notice) => notice.includes("产品行为 1 个文件")));
    assert.equal(localToday(new Date("2026-12-10T10:00:00+08:00")), "2026-12-10");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("documented npm scripts must exist in package.json", () => {
  const root = tempRoot();
  try {
    writeDocs(root);
    write(root, "package.json", JSON.stringify({ version: "0.7.6", scripts: { check: "x" } }));
    write(root, "README.md", "跑 `npm run check` 和 `npm run ghost`。\n");

    const result = checkDocuments(root, gitOk);
    assert.ok(result.errors.some((error) => error.includes("npm run ghost")));
    assert.ok(!result.errors.some((error) => error.includes("npm run check")));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});