import type { BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/** 一个可以截图的界面：怎么进入、等多久、有什么前置条件。 */
export type UiSurface = {
  id: string;
  label: string;
  /** 进入这个界面；返回 false 表示当前状态下进不去（例如没有成员）。 */
  enter: (window: BrowserWindow) => Promise<boolean>;
  settleMs?: number;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 渲染进程可能卡住；任何一步都不许把整轮截图挂死。 */
function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  what: string,
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(
        () => reject(new Error(`${what} 超时（${ms}ms）`)),
        ms,
      ).unref?.();
    }),
  ]);
}

/** 所有渲染进程求值都走这里，超时就当这一步失败。 */
function evaluate<T>(
  window: BrowserWindow,
  script: string,
  label = '渲染进程求值',
): Promise<T> {
  return withTimeout(
    window.webContents.executeJavaScript(script) as Promise<T>,
    8_000,
    label,
  );
}

/** 等两帧，让 React 的布局在截图前落地。 */
const settleFrames = (window: BrowserWindow) =>
  evaluate(
    window,
    'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  );

async function clickByText(window: BrowserWindow, text: string) {
  return (await evaluate(
    window,
    `(() => {
    const target = [...document.querySelectorAll('button, a, [role="tab"], [role="button"]')]
      .find((element) => (element.textContent ?? '').replace(/\\s+/g, ' ').trim().startsWith(${JSON.stringify(text)})
        && element.getBoundingClientRect().width > 0);
    if (!target) return false;
    target.click();
    return true;
  })()`,
  )) as boolean;
}

async function setViewport(
  window: BrowserWindow,
  width: number,
  height: number,
) {
  window.setContentSize(width, height);
  await settleFrames(window);
}

/** 截图之间回到干净状态：关掉对话框、回到对话页，避免上一张的状态污染下一张。 */
async function resetToChat(window: BrowserWindow) {
  await evaluate(
    window,
    `(() => {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    const close = document.querySelector(
      '.n-dialog-close, .icon-button[aria-label="关闭对话框"], [aria-label="关闭"]',
    );
    if (close) close.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const chat = [...document.querySelectorAll('button, a')].find((element) =>
      (element.textContent ?? '').replace(/\\s+/g, ' ').trim().startsWith('对话'),
    );
    if (chat) chat.click();
  })()`,
  );
  await settleFrames(window);
}

const SIDEBAR = [
  { id: 'chat', label: '对话', text: '对话' },
  { id: 'team', label: '团队', text: '团队' },
  { id: 'market', label: '市场', text: '市场' },
] as const;

/** 界面清单：加一个界面只在这里加一条，截图脚本不用改。 */
export const UI_SURFACES: UiSurface[] = [
  ...SIDEBAR.map((item): UiSurface => ({
    id: item.id,
    label: item.label,
    enter: (window) => clickByText(window, item.text),
  })),
  {
    id: 'agent-dialog',
    label: '新建伙伴对话框',
    enter: async (window) => {
      await clickByText(window, '对话');
      return (await evaluate(
        window,
        `(() => {
          const button = [...document.querySelectorAll('button')].find((candidate) =>
            candidate.innerText.includes('新建伙伴'),
          );
          if (!button) return false;
          button.click();
          return true;
        })()`,
      )) as boolean;
    },
    settleMs: 500,
  },
  {
    id: 'team-detail',
    label: '团队详情',
    enter: async (window) => {
      await clickByText(window, '团队');
      return (await evaluate(
        window,
        `(() => {
          const row = document.querySelector('.n-list-row');
          if (!row) return false;
          row.click();
          return true;
        })()`,
      )) as boolean;
    },
    settleMs: 800,
  },
  {
    id: 'matter-detail',
    label: '事项详情',
    enter: async (window) => {
      await clickByText(window, '团队');
      await evaluate(
        window,
        `(() => {
          document.querySelector('.n-list-row')?.click();
        })()`,
      );
      await wait(300);
      await evaluate(
        window,
        `(() => {
          document.querySelector('.n-team-view .n-list-row')?.click();
        })()`,
      );
      await wait(300);
      return (await evaluate(
        window,
        `(() => {
          const row = [...document.querySelectorAll('.n-team-view .n-list-row')].find((candidate) =>
            candidate.innerText.includes('验收首页'),
          );
          if (!row) return false;
          row.click();
          return true;
        })()`,
      )) as boolean;
    },
    settleMs: 800,
  },
  {
    id: 'agent-space',
    label: 'Agent 个人空间',
    enter: async (window) => {
      await clickByText(window, '团队');
      await evaluate(
        window,
        `(() => {
          const row = document.querySelector('.n-list-row');
          row?.click();
        })()`,
      );
      await wait(300);
      return (await evaluate(
        window,
        `(() => {
          const member = document.querySelector('.n-team-view .n-list-row [role="button"]');
          if (!member) return false;
          member.click();
          return true;
        })()`,
      )) as boolean;
    },
    settleMs: 1_000,
  },
  {
    id: 'settings',
    label: '设置',
    enter: (window) => clickByText(window, '设置'),
    settleMs: 1_200,
  },
  {
    id: 'chat-narrow',
    label: '窄窗口对话',
    enter: async (window) => {
      await clickByText(window, '对话');
      await setViewport(window, 680, 560);
      return true;
    },
    settleMs: 1_200,
  },
];

function visibleTextScript() {
  return `(() => {
    const pick = (selector) => {
      const element = document.querySelector(selector);
      return element ? (element.textContent ?? '').replace(/\\s+/g, ' ').trim() : null;
    };
    return {
      title: document.title,
      url: location.href,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      brand: pick('.core-brand'),
      headings: [...document.querySelectorAll('h1, h2, h3')]
        .filter((element) => element.getBoundingClientRect().width > 0)
        .map((element) => (element.textContent ?? '').replace(/\\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 8),
      dialogs: [...document.querySelectorAll('[role="dialog"]')]
        .map((element) => element.getAttribute('aria-label'))
        .filter(Boolean),
    };
  })()`;
}

export type UiCaptureResult = {
  outDir: string;
  manifestPath: string;
  shots: Array<{
    id: string;
    label: string;
    png: string;
    bytes: number;
    entered: boolean;
    viewport: { width: number; height: number };
    headings: string[];
    dialogs: string[];
  }>;
};

/**
 * 逐个进入界面、截图、写 manifest。失败不抛异常：把进入失败记进 manifest，
 * 让一次运行能看到所有界面，而不是第一个失败就中断。
 */
export async function captureUiSurfaces(
  window: BrowserWindow,
  options: { outDir: string; surfaces?: string[]; settleMs?: number },
): Promise<UiCaptureResult> {
  const outDir = path.resolve(options.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const wanted =
    options.surfaces && options.surfaces.length
      ? UI_SURFACES.filter((surface) => options.surfaces!.includes(surface.id))
      : UI_SURFACES;
  if (!wanted.length) {
    throw new Error(`没有匹配的界面：${options.surfaces?.join(', ') ?? ''}`);
  }
  const originalSize = window.getContentSize();
  const shots: UiCaptureResult['shots'] = [];
  try {
    for (const surface of wanted) {
      await resetToChat(window);
      let entered = false;
      try {
        entered = await surface.enter(window);
      } catch {
        entered = false;
      }
      await wait(surface.settleMs ?? options.settleMs ?? 900);
      await settleFrames(window);
      const png = path.join(outDir, `${surface.id}.png`);
      const image = await withTimeout(
        window.webContents.capturePage(),
        15_000,
        '截图',
      );
      fs.writeFileSync(png, image.toPNG());
      const info = (await evaluate(window, visibleTextScript())) as {
        viewport: { width: number; height: number };
        headings: string[];
        dialogs: string[];
      };
      shots.push({
        id: surface.id,
        label: surface.label,
        png,
        bytes: fs.statSync(png).size,
        entered,
        viewport: info.viewport,
        headings: info.headings,
        dialogs: info.dialogs,
      });
    }
  } finally {
    // 截图期间改过窗口大小的话，恢复原样，别把用户窗口留在窄尺寸。
    if (originalSize.length === 2) {
      window.setContentSize(originalSize[0], originalSize[1]);
    }
  }
  const manifestPath = path.join(outDir, 'manifest.json');
  fs.writeFileSync(
    manifestPath,
    JSON.stringify({ capturedAt: new Date().toISOString(), shots }, null, 2),
  );
  return { outDir, manifestPath, shots };
}

/** 从环境变量解析要截的界面：`all` 或不填表示全部，否则逗号分隔的 id。 */
export function surfacesFromEnv(value: string | undefined): string[] | null {
  if (!value || value === 'all') return null;
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}
