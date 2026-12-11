import { NoemaButton } from '../ui/noema-button';
import { NoemaOverlay } from '../ui/noema-overlay';
import { Icon } from '../chat/presentation';
import type { SocialChatController } from '../chat/use-social-chat-controller';

/**
 * 设置只保留应用自己拥有的事：伙伴、群聊、项目。
 * 模型、工具、权限、搜索都由执行器（宿主）管理，入口在对话框与任务里，这里不再重复。
 */
type PartnerSettingsDialogModel = Pick<
  SocialChatController,
  | 'setSettingsOpen'
  | 'dialogRef'
  | 'settingsOpen'
  | 'closeSettingsDialog'
  | 'agentTriggerRef'
  | 'setCreateAgentOpen'
  | 'groupTriggerRef'
  | 'setCreateGroupOpen'
  | 'projectTriggerRef'
  | 'setCreateProjectOpen'
>;

export function PartnerSettingsDialog({
  model,
}: {
  model: PartnerSettingsDialogModel;
}) {
  const {
    setSettingsOpen,
    dialogRef,
    settingsOpen,
    closeSettingsDialog,
    agentTriggerRef,
    setCreateAgentOpen,
    groupTriggerRef,
    setCreateGroupOpen,
    projectTriggerRef,
    setCreateProjectOpen,
  } = model;
  return settingsOpen ? (
    <NoemaOverlay isOpen={settingsOpen} onClose={closeSettingsDialog}>
      <form
        ref={dialogRef}
        className="social-dialog settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connection-settings-title"
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="dialog-heading">
          <div>
            <h2 id="connection-settings-title">设置</h2>
            <p>伙伴、群聊与项目。</p>
          </div>
          <NoemaButton
            className="icon-button"
            type="button"
            aria-label="关闭"
            onClick={closeSettingsDialog}
          >
            <Icon name="close" />
          </NoemaButton>
        </div>
        <div className="settings-dialog-scroll">
          <div className="settings-administration">
            <NoemaButton
              type="button"
              ref={agentTriggerRef}
              onClick={() => {
                setSettingsOpen(false);
                setCreateAgentOpen(true);
              }}
            >
              <Icon name="user-add" />
              新建伙伴
            </NoemaButton>
            <NoemaButton
              type="button"
              ref={groupTriggerRef}
              onClick={() => {
                setSettingsOpen(false);
                setCreateGroupOpen(true);
              }}
            >
              <Icon name="users" />
              新建群聊
            </NoemaButton>
            <NoemaButton
              type="button"
              ref={projectTriggerRef}
              onClick={() => {
                setSettingsOpen(false);
                setCreateProjectOpen(true);
              }}
            >
              <Icon name="project" />
              新建项目
            </NoemaButton>
          </div>
          <p className="dialog-footnote">
            模型、工具、权限与搜索由执行器管理。模型在对话框下方选择，权限请求随任务弹出，
            设置里不再重复这些入口。
          </p>
        </div>
      </form>
    </NoemaOverlay>
  ) : null;
}
