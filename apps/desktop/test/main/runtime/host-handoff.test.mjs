import test from 'node:test';
import assert from 'node:assert/strict';

import { buildHandoffBrief } from '../../../src/main/runtime/host-handoff.ts';

test('the handoff brief says who handed over and keeps roles labelled', () => {
  const brief = buildHandoffBrief({
    messages: [
      { role: 'user', content: '把构建修好' },
      { role: 'assistant', content: '先看失败用例' },
      { role: 'tool', content: 'npm test: 3 failed' },
    ],
    from: 'host-a',
    to: 'host-b',
    workspace: 'C:\\work',
  });
  assert.match(brief, /从「host-a」换成了「host-b」/u);
  assert.match(brief, /工作区：C:\\work/u);
  assert.match(brief, /用户：\n把构建修好/u);
  assert.match(brief, /工具：\nnpm test: 3 failed/u);
  assert.match(brief, /不要复述这段说明/u);
});

test('the handoff brief is bounded and keeps the latest turns', () => {
  const messages = Array.from({ length: 40 }, (_, index) => ({
    role: index % 2 === 0 ? 'user' : 'assistant',
    content: `line-${index}`,
  }));
  const brief = buildHandoffBrief({ messages });
  assert.ok(brief.length <= 9_000, `brief too long: ${brief.length}`);
  assert.match(brief, /line-39/u);
  assert.doesNotMatch(brief, /line-0\n/u);
});

test('an unknown handover still explains itself without inventing host names', () => {
  const brief = buildHandoffBrief({
    messages: [{ role: 'user', content: '继续' }],
  });
  assert.match(brief, /执行者发生了更换/u);
  assert.doesNotMatch(brief, /host-/u);
});

test('the brief keeps messages in chronological order', () => {
  const brief = buildHandoffBrief({
    messages: [
      { role: 'user', content: '第一句' },
      { role: 'assistant', content: '第二句' },
      { role: 'user', content: '第三句' },
    ],
  });
  assert.ok(brief.indexOf('第一句') < brief.indexOf('第二句'));
  assert.ok(brief.indexOf('第二句') < brief.indexOf('第三句'));
});

test('already-applied effects are stated before the transcript', () => {
  const brief = buildHandoffBrief({
    messages: [{ role: 'user', content: '继续' }],
    effects:
      '改过 src/a.ts（+3/−1）；跑过 npm test（通过）；工单 task-1 仍在执行。',
  });
  assert.match(brief, /已经发生的变化/u);
  assert.match(brief, /改过 src\/a\.ts/u);
  assert.ok(
    brief.indexOf('已经发生的变化') < brief.indexOf('用户：'),
    '副作用要先说，模型才知道别重复做',
  );
});

test('a huge latest message is clipped instead of dropping every earlier turn', () => {
  const brief = buildHandoffBrief({
    messages: [
      { role: 'user', content: '目标：修好构建' },
      { role: 'user', content: 'x'.repeat(20_000) },
    ],
  });
  assert.match(brief, /目标：修好构建/u);
  assert.ok(brief.length <= 8_400, 'brief too long: ' + brief.length);
});
