import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ApprovalCard,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  ListRow,
  LoadingState,
  Select,
  TraceRow,
} from './primitives';
import './tokens.css';

function Gallery() {
  const [model, setModel] = useState('deepseek-flash');
  const [open, setOpen] = useState(false);

  return (
    <main className="n-gallery">
      <h1>Noema 组件画廊</h1>
      <p>结构阶段验收用；视觉语言在 S6 统一。</p>

      <section>
        <h2>Buttons</h2>
        <div className="n-row">
          <Button>默认</Button>
          <Button variant="primary">主操作</Button>
          <Button variant="danger">危险</Button>
          <Button disabled>禁用</Button>
        </div>
      </section>

      <section>
        <h2>Fields</h2>
        <div className="n-row">
          <Field label="名称">
            <input className="n-input" defaultValue="Noema" />
          </Field>
          <Field label="模型">
            <Select
              ariaLabel="模型"
              value={model}
              onChange={setModel}
              options={[
                {
                  value: 'deepseek-flash',
                  label: 'deepseek-flash',
                  group: 'deepseek-account',
                },
                { value: 'combo:1m', label: 'combo:1m', group: 'a' },
                { value: 'ernie', label: 'ernie', group: '百度千帆' },
              ]}
            />
          </Field>
        </div>
      </section>

      <section>
        <h2>List</h2>
        <div className="n-list">
          <ListRow title="Noema" meta="置顶" />
          <ListRow title="前端工程师" meta="3 未读" />
          <ListRow title="研发团队" meta="2 项目" />
        </div>
      </section>

      <section>
        <h2>Trace</h2>
        <div className="n-row">
          <TraceRow
            title="读取项目文件"
            status="completed"
            detail="src/main.ts"
          />
          <TraceRow title="运行测试" status="running" />
          <TraceRow title="写入失败" status="failed" detail="权限拒绝" />
        </div>
      </section>

      <section>
        <h2>Approval</h2>
        <ApprovalCard
          title="允许运行命令？"
          options={[
            { id: 'once', label: '允许', kind: 'allow_once' },
            { id: 'always', label: '总是允许', kind: 'allow_always' },
            { id: 'deny', label: '拒绝', kind: 'reject_once' },
          ]}
          onAnswer={() => {}}
        />
      </section>

      <section>
        <h2>States</h2>
        <div className="n-row">
          <EmptyState text="还没有团队。先建一个，或从市场招入成员。" />
          <LoadingState />
          <ErrorState text="执行器未就绪。" action={<Button>重试</Button>} />
        </div>
      </section>

      <section>
        <h2>Dialog</h2>
        <Button onClick={() => setOpen(true)}>打开对话框</Button>
        {open ? (
          <Dialog title="设置" onClose={() => setOpen(false)}>
            <p>对话框内容。</p>
          </Dialog>
        ) : null}
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Gallery />);
