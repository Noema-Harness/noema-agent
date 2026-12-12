import type { BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 假宿主 E2E：在真实 Electron 窗口里发一条消息、等回复、答一个批准。
 *
 * 依赖 preload 的 NOEMA_FAKE_UI_BRIDGE=1（见 src/preload/fake-bridge.ts）。
 * 结果写 e2e-result.json；任何一步失败都写清楚是哪一步、选择器是什么。
 */
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function evaluate<T>(window: BrowserWindow, script: string): Promise<T> {
  return (await window.webContents.executeJavaScript(script)) as T;
}

async function poll(
  window: BrowserWindow,
  script: string,
  what: string,
  timeoutMs = 15_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluate<boolean>(window, script)) return;
    await wait(150);
  }
  throw new Error(`等待超时：${what}`);
}

const readyScript = `Boolean(document.querySelector('.n-textarea'))`;

const setDraftScript = `(() => {
  const area = document.querySelector('.n-textarea');
  if (!area) return false;
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value',
  ).set;
  setter.call(area, '帮我看看首页验收');
  area.dispatchEvent(new Event('input', { bubbles: true }));
  return area.value;
})()`;

const clickSendScript = `(() => {
  const area = document.querySelector('.n-textarea');
  if (!area) return 'no-composer';
  const button = Array.from(
    document.querySelectorAll('.n-composer-actions button'),
  ).find((candidate) => candidate.textContent?.includes('发送'));
  if (!button) return 'no-send-button';
  if (button.disabled) return 'send-disabled';
  button.click();
  return 'clicked';
})()`;

const replyScript = `document.body.innerText.includes('这条回复来自假宿主')`;

const approvalScript = `Boolean(document.querySelector('.n-approval'))`;

const allowScript = `(() => {
  const card = document.querySelector('.n-approval');
  if (!card) return 'no-card';
  const button = Array.from(card.querySelectorAll('button')).find((candidate) =>
    candidate.textContent?.includes('允许'),
  );
  if (!button) return 'no-allow';
  button.click();
  return 'clicked';
})()`;

const approvalGoneScript = `!document.querySelector('.n-approval')`;

const authorScript = `(() => {
  const text = document.body.innerText;
  return text.includes('你') && text.includes('Noema');
})()`;

function navScript(label: string) {
  return `(() => {
  const button = Array.from(document.querySelectorAll('.n-nav button, .n-nav a, .n-nav div')).find((candidate) =>
    candidate.textContent?.trim() === '${label}',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
}

const navTeamsScript = navScript('团队');
const navMarketScript = navScript('市场');
const navSettingsScript = navScript('设置');
const teamsScript = `document.body.innerText.includes('核心团队')`;
const marketScript = `document.body.innerText.includes('前端工程师')`;
const settingsScript = `document.body.innerText.includes('工作区根目录')`;

const enterTeamScript = `(() => {
  const row = Array.from(document.querySelectorAll('.n-list-row')).find((candidate) =>
    candidate.innerText.includes('核心团队'),
  );
  if (!row) return 'missing';
  row.click();
  return 'clicked';
})()`;
const teamViewScript = `Boolean(document.querySelector('.n-team-view')?.innerText.includes('成员'))`;
const memberYuScript = `[...document.querySelectorAll('.n-team-view .n-list-row')].some((row) => row.innerText.includes('余'))`;
const removeYuScript = `(() => {
  const row = Array.from(document.querySelectorAll('.n-team-view .n-list-row')).find((candidate) =>
    candidate.innerText.includes('余'),
  );
  const button = row && Array.from(row.querySelectorAll('button')).find((candidate) =>
    candidate.innerText.includes('移出'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const noYuScript = `![...document.querySelectorAll('.n-team-view .n-list-row')].some((row) => row.innerText.includes('余'))`;
const addYuScript = `(() => {
  const select = document.querySelector('select[aria-label="待加入成员"]');
  if (!select) return 'no-select';
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(select, 'agent-yu');
  select.dispatchEvent(new Event('change', { bubbles: true }));
  const button = Array.from(document.querySelectorAll('.n-team-view button')).find((candidate) =>
    candidate.innerText.includes('加入团队'),
  );
  if (!button) return 'no-add';
  button.click();
  return 'clicked';
})()`;
const leadYuScript = `(() => {
  const row = Array.from(document.querySelectorAll('.n-team-view .n-list-row')).find((candidate) =>
    candidate.innerText.includes('余'),
  );
  const button = row && Array.from(row.querySelectorAll('button')).find((candidate) =>
    candidate.innerText.includes('设为负责人'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const yuLeadScript = `(() => {
  const row = Array.from(document.querySelectorAll('.n-team-view .n-list-row')).find((candidate) =>
    candidate.innerText.includes('余'),
  );
  return Boolean(row && row.innerText.includes('负责人'));
})()`;
const openProjectScript = `(() => {
  const row = [...document.querySelectorAll('.n-team-view .n-list-row')].find((candidate) =>
    candidate.innerText.includes('新项目'),
  );
  if (!row) {
    return document.body.innerText.includes('事项') ? 'already' : 'missing';
  }
  row.click();
  return 'clicked';
})()`;
const openMatterScript = `(() => {
  const row = [...document.querySelectorAll('.n-list-row')].find((candidate) =>
    candidate.innerText.includes('验收首页'),
  );
  if (!row) return 'missing';
  row.click();
  return 'clicked';
})()`;
const matterViewScript = `document.body.innerText.includes('证据')`;
const fillThreadScript = `(() => {
  const area = document.querySelector('.n-team-view textarea');
  if (!area) return 'no-area';
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  setter.call(area, '首页我看过了，可以验收。');
  area.dispatchEvent(new Event('input', { bubbles: true }));
  return 'filled';
})()`;
const sendThreadScript = `(() => {
  const button = [...document.querySelectorAll('.n-team-view button')].find((candidate) =>
    candidate.innerText.trim() === '发送',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const threadSentScript = `document.body.innerText.includes('首页我看过了')`;
const openDiffScript = `(() => {
  const button = [...document.querySelectorAll('.n-team-view button')].find((candidate) =>
    candidate.innerText.includes('src/pages/home.tsx'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const diffVisibleScript = `Boolean(document.querySelector('.n-diff'))`;

const acceptMatterScript = `(() => {
  const button = [...document.querySelectorAll('.n-team-view button')].find((candidate) =>
    candidate.innerText.trim() === '验收',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const matterDoneScript = `document.body.innerText.includes('已完成')`;

const hireScript = `(() => {
  const buttons = [...document.querySelectorAll('button')].filter((candidate) =>
    (candidate.textContent ?? '').includes('招入'),
  );
  const button = buttons[buttons.length - 1];
  if (!button) {
    return 'missing-' + JSON.stringify(
      [...document.querySelectorAll('*')]
        .filter(
          (element) =>
            element.children.length === 0 &&
            (element.textContent ?? '').trim() === '招入',
        )
        .map((element) => element.tagName + '.' + element.className),
    );
  }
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

const participantsScript = `(() => {
  const button = [...document.querySelectorAll('.n-list-row button')].find((candidate) =>
    candidate.innerText.trim() === '参与者',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const pickMeetingAgentScript = `(() => {
  const select = document.querySelector('select[aria-label="会议成员"]');
  if (!select) return 'no-select';
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(select, 'agent-yu');
  select.dispatchEvent(new Event('change', { bubbles: true }));
  return 'picked';
})()`;
const joinMeetingScript = `(() => {
  const panel = document.querySelector('.n-meeting-end');
  const button = panel && [...panel.querySelectorAll('button')].find((candidate) =>
    candidate.innerText.trim() === '加入',
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const joinedScript = `document.querySelector('.n-meeting-end')?.innerText.includes('余') ?? false`;

const fillMcpScript = `(() => {
  const name = document.querySelector('input[placeholder="名称"]');
  const url = document.querySelector('input[placeholder="http(s) 地址"]');
  if (!name || !url) return 'no-inputs';
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(name, '工具集');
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
const mcpAddedScript = `document.body.innerText.includes('工具集')`;

const openCreateAgentScript = `(() => {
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

const openProjectFormScript = `(() => {
  const button = [...document.querySelectorAll('.n-section-head button')].find((candidate) =>
    candidate.innerText.includes('立项'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const fillProjectScript = `(() => {
  const input = document.querySelector('input[placeholder="项目名称"]');
  if (!input) return 'no-input';
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, '新项目');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return 'filled';
})()`;
const chooseWorkspaceScript = `(() => {
  const button = Array.from(document.querySelectorAll('.n-team-view button')).find((candidate) =>
    candidate.innerText.includes('选择工作文件夹'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const workspacePickedScript = `document.querySelector('.n-team-view')?.innerText.includes('/fixture/new-project') ?? false`;
const createProjectScript = `(() => {
  const row = [...document.querySelectorAll('.n-team-view section .n-row')].find((candidate) =>
    [...candidate.querySelectorAll('button')].some(
      (button) => button.innerText.trim() === '立项',
    ),
  );
  const button = row && [...row.querySelectorAll('button')].find((candidate) =>
    candidate.innerText.trim() === '立项',
  );
  if (!button) return 'no-create';
  if (button.disabled) return 'disabled';
  button.click();
  return 'clicked';
})()`;
const projectCreatedScript = `document.querySelector('.n-team-view')?.innerText.includes('新项目') ?? false`;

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
  setter.call(input, '周会');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const section = [...document.querySelectorAll('.n-team-view section')].find(
    (candidate) => candidate.querySelector('h3')?.innerText.trim() === '会议',
  );
  const row = section?.querySelector('.n-row');
  const button = row && [...row.querySelectorAll('button')].find((candidate) =>
    candidate.innerText.includes('发起'),
  );
  if (!button) return 'no-create';
  button.click();
  return 'clicked';
})()`;
const meetingScript = `document.querySelector('.n-team-view')?.innerText.includes('周会') ?? false`;
const enterMeetingScript = `(() => {
  const row = Array.from(document.querySelectorAll('.n-list-row')).find((candidate) =>
    candidate.innerText.includes('周会'),
  );
  const button = row && Array.from(row.querySelectorAll('button')).find((candidate) =>
    candidate.innerText.includes('进入'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const meetingRoomScript = `document.body.innerText.includes('周会')`;
const endMeetingScript = `(() => {
  const row = Array.from(document.querySelectorAll('.n-list-row')).find((candidate) =>
    candidate.innerText.includes('周会'),
  );
  const button = row && Array.from(row.querySelectorAll('button')).find((candidate) =>
    candidate.innerText.includes('结束'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const fillMinutesScript = `(() => {
  const areas = Array.from(document.querySelectorAll('.n-meeting-end textarea'));
  if (areas.length < 2) return 'no-areas';
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  setter.call(areas[0], '定了下周上线');
  areas[0].dispatchEvent(new Event('input', { bubbles: true }));
  setter.call(areas[1], '先修登录，再发版');
  areas[1].dispatchEvent(new Event('input', { bubbles: true }));
  return 'filled';
})()`;
const confirmEndScript = `(() => {
  const button = Array.from(document.querySelectorAll('.n-meeting-end button')).find((candidate) =>
    candidate.innerText.includes('确认结束'),
  );
  if (!button) return 'missing';
  button.click();
  return 'clicked';
})()`;
const meetingEndedScript = `![...document.querySelectorAll('.n-list-row')].some((row) =>
  row.innerText.includes('周会'),
)`;

export async function runUiFakeHostE2e(
  window: BrowserWindow,
  outDir: string,
): Promise<{ ok: boolean; steps: Array<{ step: string; detail: string }> }> {
  const steps: Array<{ step: string; detail: string }> = [];
  const record = (step: string, detail: string) => {
    steps.push({ step, detail });
  };
  try {
    await poll(window, readyScript, '对话输入框出现');
    record('composer', 'ready');
    record(
      'bridge',
      await evaluate<string>(
        window,
        `(async () => {
          const state = await window.noema.getSocialState();
          const room = await window.noema.getSocialRoom('room-noema');
          return JSON.stringify({
            connected: state.connected,
            rooms: state.rooms.length,
            agents: state.agents.length,
            members: room.members.length,
            messages: room.messages.length,
          });
        })()`,
      ),
    );

    const draft = await evaluate<string>(window, setDraftScript);
    if (draft !== '帮我看看首页验收') throw new Error('输入框未接受草稿');
    record('draft', draft);

    const clicked = await evaluate<string>(window, clickSendScript);
    if (clicked !== 'clicked') throw new Error(`发送未触发：${clicked}`);
    record('send', 'clicked');

    await poll(window, replyScript, '假宿主回复出现');
    record('reply', 'visible');

    await poll(window, approvalScript, '批准卡片出现');
    record('approval', 'visible');

    const author = await evaluate<boolean>(window, authorScript);
    if (!author) throw new Error('作者标注缺失（你 / Noema）');
    record('authors', 'visible');

    const allowed = await evaluate<string>(window, allowScript);
    if (allowed !== 'clicked') throw new Error(`批准未触发：${allowed}`);
    await poll(window, approvalGoneScript, '批准卡片消失');
    record('approval-answered', 'gone');

    const run = async (
      label: string,
      script: string,
      ready: string,
      waitFor: string,
    ) => {
      const moved = await evaluate<string>(window, script);
      if (moved.startsWith('missing') || moved.startsWith('no-')) {
        throw new Error(`执行${label}失败：${moved}`);
      }
      await poll(window, ready, waitFor);
      record(label, 'done');
    };

    await run(
      'open-create-agent',
      openCreateAgentScript,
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
    await run('view-团队', navTeamsScript, teamsScript, '团队列表出现');
    await run('enter-team', enterTeamScript, teamViewScript, '团队成员出现');
    await run('remove-member', removeYuScript, noYuScript, '成员被移出');
    await run('add-member', addYuScript, memberYuScript, '成员被加入');
    await run('set-lead', leadYuScript, yuLeadScript, '负责人变更');
    await run(
      'open-project-form',
      openProjectFormScript,
      `Boolean(document.querySelector('input[placeholder="项目名称"]'))`,
      '立项表单',
    );
    await run(
      'fill-project',
      fillProjectScript,
      `Boolean(document.querySelector('input[placeholder="项目名称"]')?.value)`,
      '项目名可填',
    );
    await run(
      'choose-workspace',
      chooseWorkspaceScript,
      workspacePickedScript,
      '工作区已选',
    );
    await run(
      'create-project',
      createProjectScript,
      projectCreatedScript,
      '项目创建',
    );
    await run(
      'open-project',
      openProjectScript,
      `document.body.innerText.includes('事项')`,
      '项目详情',
    );
    await run('open-matter', openMatterScript, matterViewScript, '事项详情');
    await run(
      'fill-thread',
      fillThreadScript,
      `Boolean(document.querySelector('.n-team-view textarea')?.value)`,
      '线程可填',
    );
    await run(
      'send-thread',
      sendThreadScript,
      threadSentScript,
      '线程消息出现',
    );
    await run('open-diff', openDiffScript, diffVisibleScript, 'diff 展开');
    await run(
      'accept-matter',
      acceptMatterScript,
      matterDoneScript,
      '事项验收',
    );

    await run('view-团队', navTeamsScript, teamsScript, '团队列表出现');
    await run('enter-team', enterTeamScript, teamViewScript, '团队成员出现');

    await run(
      'open-meeting-form',
      openMeetingFormScript,
      `Boolean(document.querySelector('input[placeholder="例如：本周方案评审"]'))`,
      '会议表单',
    );
    await run('create-meeting', createMeetingScript, meetingScript, '会议出现');
    record(
      'meeting-api',
      await evaluate<string>(window, 'typeof window.noema.getMeeting'),
    );
    await run(
      'participants',
      participantsScript,
      `Boolean(document.querySelector('select[aria-label="会议成员"]'))`,
      '参与者面板',
    );
    await run(
      'pick-meeting-agent',
      pickMeetingAgentScript,
      `Boolean(document.querySelector('select[aria-label="会议成员"]'))`,
      '成员可选',
    );
    await run('join-meeting', joinMeetingScript, joinedScript, '成员加入会议');
    await run(
      'enter-meeting',
      enterMeetingScript,
      meetingRoomScript,
      '会议线程出现',
    );
    await run('view-团队', navTeamsScript, teamsScript, '团队列表出现');
    await run('enter-team', enterTeamScript, teamViewScript, '团队成员出现');
    await run(
      'end-meeting',
      endMeetingScript,
      `Boolean(document.querySelector('.n-meeting-end'))`,
      '结束表单出现',
    );
    await run(
      'fill-minutes',
      fillMinutesScript,
      `document.querySelectorAll('.n-meeting-end textarea').length >= 2`,
      '纪要与决定可填',
    );
    await run('confirm-end', confirmEndScript, meetingEndedScript, '会议结束');
    await run('view-市场', navMarketScript, marketScript, '市场条目出现');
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
      '招入的成员出现在对话列表',
    );
    await run('view-设置', navSettingsScript, settingsScript, '设置项出现');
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
      const body = await evaluate<string>(
        window,
        'JSON.stringify({text: document.body.innerText.slice(0,300), url: location.href, areas: document.querySelectorAll("textarea").length, cls: Array.from(document.querySelectorAll("textarea")).map((a) => a.className)})',
      );
      record('body', body);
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
