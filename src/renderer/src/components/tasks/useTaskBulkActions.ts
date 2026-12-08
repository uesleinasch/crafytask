import { useContext } from 'react'
import { App } from 'antd'
import { CATEGORY_LABELS, STATUS_LABELS, type TaskCategory, type TaskStatus } from '@shared/types'
import { localDateString } from '@shared/dueState'
import { TaskMenuChangedContext } from '@renderer/components/taskMenuContext'
import { errorMessage } from '@renderer/components/settings/settingsStatus'
import { plural, runsCancelNotice, todayToggle } from './bulkActionText'

export interface TaskBulkActions {
  setStatus: (ids: number[], status: TaskStatus) => Promise<void>
  setCategory: (ids: number[], category: TaskCategory) => Promise<void>
  moveToProject: (ids: number[], projectId: number | null, projectName?: string) => Promise<void>
  toggleToday: (items: { id: number; scheduled_date?: string | null }[]) => Promise<void>
  archive: (ids: number[]) => Promise<void>
  confirmDelete: (ids: number[]) => void
}

export function useTaskBulkActions(onDone?: () => void): TaskBulkActions {
  const { message, modal } = App.useApp()
  const onChanged = useContext(TaskMenuChangedContext)

  const run = async (action: () => Promise<unknown>, success: string): Promise<void> => {
    try {
      await action()
      message.success(success)
    } catch (error) {
      console.error('[useTaskBulkActions]', error)
      message.error(
        error instanceof Error ? errorMessage(error) : 'Não foi possível concluir a ação'
      )
    } finally {
      onChanged()
      onDone?.()
    }
  }

  return {
    setStatus: (ids, status) =>
      run(
        () =>
          ids.length === 1
            ? window.api.updateStatus(ids[0], status)
            : window.api.bulkUpdateStatus(ids, status),
        `${plural(ids.length, 'tarefa marcada', 'tarefas marcadas')} como ${STATUS_LABELS[status]}`
      ),
    setCategory: (ids, category) =>
      run(
        () => Promise.all(ids.map((id) => window.api.updateTask(id, { category }))),
        `Categoria: ${CATEGORY_LABELS[category]}`
      ),
    moveToProject: (ids, projectId, projectName) =>
      run(
        () => window.api.bulkMoveToProject(ids, projectId),
        projectId === null
          ? `${plural(ids.length, 'tarefa', 'tarefas')} sem projeto`
          : `${plural(ids.length, 'tarefa movida', 'tarefas movidas')} para ${projectName ?? 'o projeto'}`
      ),
    toggleToday: (items) => {
      const { date, success } = todayToggle(items, localDateString(new Date()))
      return run(
        () => Promise.all(items.map((item) => window.api.scheduleTaskForDate(item.id, date))),
        success
      )
    },
    archive: (ids) =>
      run(
        () => window.api.bulkSetArchived(ids, true),
        plural(ids.length, 'tarefa arquivada', 'tarefas arquivadas')
      ),
    confirmDelete: (ids) => {
      void window.api
        .countTaskActiveRuns(ids)
        .catch(() => 0)
        .then((runs) => {
          modal.confirm({
            title: `Excluir ${plural(ids.length, 'tarefa', 'tarefas')}?`,
            content: `Apaga também sessões, notas e desenho. No Notion e no Google também, se a sincronização estiver ligada. A issue no Jira continua.${runsCancelNotice(runs)}`,
            okText: 'Excluir',
            okButtonProps: { danger: true },
            cancelText: 'Cancelar',
            onOk: () =>
              run(
                () => window.api.bulkDeleteTasks(ids),
                plural(ids.length, 'tarefa excluída', 'tarefas excluídas')
              )
          })
        })
    }
  }
}
