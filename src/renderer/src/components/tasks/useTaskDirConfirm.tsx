import { App, theme } from 'antd'
import { ShieldAlert } from 'lucide-react'
import type { TaskDirPatch } from '@shared/types'
import { TaskDirChangeBody } from './TaskDirChangeBody'

export type TaskDirConfirm = (taskId: number, patch: TaskDirPatch) => Promise<boolean>

export function useTaskDirConfirm(): TaskDirConfirm {
  const { modal } = App.useApp()
  const { token } = theme.useToken()
  return async (taskId, patch) => {
    const changes = await window.api.taskDirChanges(taskId, patch)
    if (changes.length === 0) return true
    return new Promise((resolve) => {
      modal.confirm({
        title: 'Rodar com acesso total em outra pasta?',
        width: 480,
        focusable: { autoFocusButton: 'cancel' },
        icon: (
          <ShieldAlert
            size={22}
            strokeWidth={1.75}
            aria-hidden
            color={token.colorWarning}
            style={{ marginInlineEnd: 12, flexShrink: 0 }}
          />
        ),
        content: (
          <TaskDirChangeBody
            changes={changes}
            what={patch.project_id !== undefined ? 'projeto' : 'pasta'}
          />
        ),
        okText: 'Rodar na pasta nova',
        cancelText: 'Manter a pasta',
        onOk: () => resolve(true),
        onCancel: () => resolve(false)
      })
    })
  }
}
