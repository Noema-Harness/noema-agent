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
  return text.includes('用户') && text.includes('Noema');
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

    for (const [label, script, ready, waitFor] of [
      ['团队', navTeamsScript, teamsScript, '团队列表出现'],
      ['市场', navMarketScript, marketScript, '市场条目出现'],
      ['设置', navSettingsScript, settingsScript, '设置项出现'],
    ] as const) {
      const moved = await evaluate<string>(window, script);
      if (moved !== 'clicked') throw new Error(`切换到${label}失败：${moved}`);
      await poll(window, ready, waitFor);
      record(`view-${label}`, 'visible');
    }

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
