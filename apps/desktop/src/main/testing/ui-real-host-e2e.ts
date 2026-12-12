import fs from 'node:fs';
import path from 'node:path';
import type { BrowserWindow } from 'electron';

/**
 * 真宿主 E2E：不注入假桥，用真实 IPC/数据库跑一遍管理动作。
 * 不发送聊天消息（需要模型），只验证创建伙伴、建团队、会议、市场与设置。
 */
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function evaluate<T>(window: BrowserWindow, script: string): Promise<T> {
  return (await window.webContents.executeJavaScript(script)) as T;
}

async function poll(
  window: BrowserWindow,
  script: string,
  what: string,
  timeoutMs = 20_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluate<boolean>(window, script)) return;
    await wait(150);
  }
  throw new Error(`等待超时：${what}`);
}

const readyScript = `Boolean(document.querySelector('.n-textarea'))`;

const openAgentScript = `(() => {
  const button = [...document.querySelectorAll('button')].find((candidate) =>
    candidate.innerText.includes('新建伙伴'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;

const fillAgentScript = `(() => {
  const dialog = document.querySelector('.n-dialog');
  if (!dialog) return 'no-dialog';
  const inputs = dialog.querySelectorAll('input');
  if (inputs.length < 2) return 'few-inputs';
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(inputs[0], '小周');
  inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
  setter.call(inputs[1], '资料核对');
  inputs[1].dispatchEvent(new Event('input', { bubbles: true }));
  const area = dialog.querySelector('textarea');
  if (area) {
    const areaSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    areaSetter.call(area, '负责来源与事实核对。');
    area.dispatchEvent(new Event('input', { bubbles: true }));
  }
  return 'filled';
})()`;

const createAgentScript = `(() => {
  const dialog = document.querySelector('.n-dialog');
  const button = dialog && [...dialog.querySelectorAll('button')].find((candidate) =>
    candidate.innerText.trim() === '创建',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;

const agentCreatedScript = `![...document.querySelectorAll('.n-dialog')].length && document.body.innerText.includes('小周')`;

const navTeamsScript = `(() => {
  const button = [...document.querySelectorAll('.n-nav button, .n-nav a, .n-nav div')].find((candidate) =>
    candidate.textContent?.trim() === '团队',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;

const teamListScript = `document.querySelector('.n-list-pane')?.innerText.includes('团队') ?? false`;

const openTeamFormScript = `(() => {
  const button = [...document.querySelectorAll('.n-pane-header button')].find((candidate) =>
    candidate.innerText.includes('新建'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const fillTeamScript = `(() => {
  const input = document.querySelector('input[placeholder="新团队名称"]');
  if (!input) return 'no-input';
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, '实测团队');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const button = [...document.querySelectorAll('.n-list-pane button')].find((candidate) =>
    candidate.innerText.trim() === '创建',
  );
  if (!button) return 'no-create';
  button.click();
  return 'clicked';
})()`;

const teamCreatedScript = `document.querySelector('.n-list-pane')?.innerText.includes('实测团队') ?? false`;

const enterTeamScript = `(() => {
  const row = [...document.querySelectorAll('.n-list-row')].find((candidate) =>
    candidate.innerText.includes('实测团队'),
  );
  if (!row) return 'missing';
  row.click();
  return 'clicked';
})()`;

const teamViewScript = `Boolean(document.querySelector('.n-team-view'))`;

const openMeetingFormScript = `(() => {
  const button = [...document.querySelectorAll('.n-section-head button')].find((candidate) =>
    candidate.innerText.includes('发起'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const createMeetingScript = `(() => {
  const input = document.querySelector('input[placeholder="例如：本周方案评审"]');
  if (!input) return 'no-input';
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, '实测会议');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const row = document.querySelector('.n-team-view section .n-row');
  const button = row && [...row.querySelectorAll('button')].find((candidate) =>
    candidate.innerText.includes('发起'),
  );
  if (!button) return 'no-create';
  button.click();
  return 'clicked';
})()`;

const meetingScript = `document.querySelector('.n-team-view')?.innerText.includes('实测会议') ?? false`;

const endMeetingScript = `(() => {
  const row = [...document.querySelectorAll('.n-list-row')].find((candidate) =>
    candidate.innerText.includes('实测会议'),
  );
  const button = row && [...row.querySelectorAll('button')].find((candidate) =>
    candidate.innerText.includes('结束'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;

const fillMinutesScript = `(() => {
  const areas = [...document.querySelectorAll('.n-meeting-end textarea')];
  if (areas.length < 1) return 'no-areas';
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  setter.call(areas[0], '真宿主实测纪要');
  areas[0].dispatchEvent(new Event('input', { bubbles: true }));
  return 'filled';
})()`;

const confirmEndScript = `(() => {
  const button = [...document.querySelectorAll('.n-meeting-end button')].find((candidate) =>
    candidate.innerText.includes('确认结束'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;

const meetingEndedScript = `![...document.querySelectorAll('.n-list-row')].some((row) =>
  row.innerText.includes('实测会议'),
)`;

const addHiredMemberScript = `(() => {
  const select = document.querySelector('select[aria-label="待加入成员"]');
  if (!select) return 'no-select';
  const option = [...select.options].find((candidate) =>
    candidate.textContent?.includes('前端工程师'),
  );
  if (!option) return 'no-option';
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(select, option.value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
  const button = [...document.querySelectorAll('.n-team-view button')].find((candidate) =>
    candidate.innerText.includes('加入团队'),
  );
  if (!button) return 'no-add';
  button.click();
  return 'clicked';
})()`;
const memberAddedScript = `[...document.querySelectorAll('.n-team-view .n-list-row')].some((row) =>
  row.innerText.includes('前端工程师'),
)`;
const leadHiredScript = `(() => {
  const row = [...document.querySelectorAll('.n-team-view .n-list-row')].find((candidate) =>
    candidate.innerText.includes('前端工程师'),
  );
  const button = row && [...row.querySelectorAll('button')].find((candidate) =>
    candidate.innerText.includes('设为负责人'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const hiredLeadScript = `(() => {
  const row = [...document.querySelectorAll('.n-team-view .n-list-row')].find((candidate) =>
    candidate.innerText.includes('前端工程师'),
  );
  return Boolean(row && row.innerText.includes('负责人'));
})()`;

const hireScript = `(() => {
  const button = [...document.querySelectorAll('.n-team-view button')].find((candidate) =>
    candidate.innerText.trim() === '招入',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const navChatScript = `(() => {
  const button = [...document.querySelectorAll('.n-nav button, .n-nav a, .n-nav div')].find((candidate) =>
    candidate.textContent?.trim() === '对话',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const hiredScript = `[...document.querySelectorAll('.n-list-pane .n-list-row')].some((row) =>
  row.innerText.includes('前端工程师'),
)`;
const fillMcpScript = `(() => {
  const name = document.querySelector('input[placeholder="名称"]');
  const url = document.querySelector('input[placeholder="http(s) 地址"]');
  if (!name || !url) return 'no-inputs';
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(name, '真宿主工具集');
  name.dispatchEvent(new Event('input', { bubbles: true }));
  setter.call(url, 'http://127.0.0.1:9000/mcp');
  url.dispatchEvent(new Event('input', { bubbles: true }));
  return 'filled';
})()`;
const addMcpScript = `(() => {
  const button = [...document.querySelectorAll('.n-team-view button')].find((candidate) =>
    candidate.innerText.trim() === '添加',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const mcpAddedScript = `document.querySelector('.n-team-view')?.innerText.includes('真宿主工具集') ?? false`;

const navMarketScript = `(() => {
  const button = [...document.querySelectorAll('.n-nav button, .n-nav a, .n-nav div')].find((candidate) =>
    candidate.textContent?.trim() === '市场',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;

const marketScript = `document.querySelector('.n-team-view')?.innerText.includes('前端工程师') ?? false`;

const navSettingsScript = `(() => {
  const button = [...document.querySelectorAll('.n-nav button, .n-nav a, .n-nav div')].find((candidate) =>
    candidate.textContent?.trim() === '设置',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;

const settingsScript = `document.querySelector('.n-team-view')?.innerText.includes('工作区根目录') ?? false`;

export async function runUiRealHostE2e(
  window: BrowserWindow,
  outDir: string,
): Promise<{ ok: boolean; steps: Array<{ step: string; detail: string }> }> {
  const steps: Array<{ step: string; detail: string }> = [];
  const record = (step: string, detail: string) => {
    steps.push({ step, detail });
  };
  const run = async (
    label: string,
    script: string,
    ready: string,
    waitFor: string,
  ) => {
    const moved = await evaluate<string>(window, script);
    if (moved === 'missing' || moved.startsWith('no-')) {
      throw new Error(`执行${label}失败：${moved}`);
    }
    await poll(window, ready, waitFor);
    record(label, 'done');
  };
  try {
    await poll(window, readyScript, '对话输入框出现');
    record('composer', 'ready');
    await run(
      'open-agent',
      openAgentScript,
      `Boolean(document.querySelector('.n-dialog'))`,
      '新建伙伴对话框',
    );
    await run(
      'fill-agent',
      fillAgentScript,
      `Boolean(document.querySelector('.n-dialog input')?.value)`,
      '伙伴资料可填',
    );
    await run(
      'create-agent',
      createAgentScript,
      agentCreatedScript,
      '伙伴创建',
    );
    await run('view-团队', navTeamsScript, teamListScript, '团队列表');
    await run(
      'open-team-form',
      openTeamFormScript,
      `Boolean(document.querySelector('input[placeholder="新团队名称"]'))`,
      '团队表单',
    );
    await run('create-team', fillTeamScript, teamCreatedScript, '团队创建');
    await run('enter-team', enterTeamScript, teamViewScript, '团队详情');
    await run(
      'open-meeting-form',
      openMeetingFormScript,
      `Boolean(document.querySelector('input[placeholder="例如：本周方案评审"]'))`,
      '会议表单',
    );
    await run('create-meeting', createMeetingScript, meetingScript, '会议创建');
    await run(
      'end-meeting',
      endMeetingScript,
      `Boolean(document.querySelector('.n-meeting-end'))`,
      '结束表单',
    );
    await run(
      'fill-minutes',
      fillMinutesScript,
      `Boolean(document.querySelector('.n-meeting-end textarea')?.value)`,
      '纪要可填',
    );
    await run('confirm-end', confirmEndScript, meetingEndedScript, '会议结束');
    await run('view-市场', navMarketScript, marketScript, '市场条目');
    await run(
      'hire',
      hireScript,
      `Boolean(document.querySelector('.n-team-view button'))`,
      '招入已触发',
    );
    await run(
      'view-对话',
      navChatScript,
      hiredScript,
      '市场招入的成员进入对话列表',
    );
    await run('view-团队', navTeamsScript, teamListScript, '团队列表');
    await run('enter-team', enterTeamScript, teamViewScript, '团队详情');
    await run(
      'add-hired',
      addHiredMemberScript,
      memberAddedScript,
      '招入成员加入团队',
    );
    await run('lead-hired', leadHiredScript, hiredLeadScript, '负责人变更');
    await run('view-设置', navSettingsScript, settingsScript, '设置项');
    await run(
      'fill-mcp',
      fillMcpScript,
      `Boolean(document.querySelector('input[placeholder="名称"]')?.value)`,
      'MCP 表单可填',
    );
    await run('add-mcp', addMcpScript, mcpAddedScript, 'MCP 已添加');
    return { ok: true, steps };
  } catch (error) {
    try {
      record(
        'body',
        await evaluate<string>(
          window,
          "JSON.stringify({text: document.body.innerText.slice(0, 500), dialog: Boolean(document.querySelector('.n-dialog'))})",
        ),
      );
    } catch {
      record('body', '(unreadable)');
    }
    record('failed', error instanceof Error ? error.message : String(error));
    return { ok: false, steps };
  } finally {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'e2e-result.json'),
      JSON.stringify({ steps }, null, 2),
    );
  }
}
