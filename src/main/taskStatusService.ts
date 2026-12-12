import type { Task, TaskStatus } from '@shared/types'

export const BLOCKED_TASK_MESSAGE = 'Tarefa bloqueada por dependências não concluídas'
export const BLOCKED_PARENT_MESSAGE = 'A tarefa pai possui dependências não concluídas'

type StatusTask = Pick<
  Task,
  'id' | 'name' | 'status' | 'is_blocked' | 'is_running' | 'parent_task_id' | 'recurrence_rule'
>

export interface StatusChangeDeps {
  getTask: (id: number) => StatusTask | undefined
  updateTaskStatus: (id: number, status: TaskStatus) => void
  stopTimer: (id: number) => void
  createNextRecurrence: (id: number) => { id: number } | null
  getNextOccurrences: (id: number) => NextOccurrence[]
  deleteTasks: (ids: number[]) => void
  unlinkRecurrence: (ids: number[]) => void
  getTaskDependents: (id: number) => number[]
  syncCalendar: (ids: number[]) => void
  autoSync: (id: number) => void
  notifyUnblocked: (id: number, name: string) => void
}

export interface NextOccurrence {
  id: number
  status: TaskStatus
  total_seconds: number
  notes_text: string | null
  has_drawing: boolean
  time_entries: number
  subtasks: number
  history: number
  note_assets: number
  dependencies: number
}

export function isUntouchedOccurrence(o: NextOccurrence): boolean {
  return (
    o.status === 'inbox' &&
    !o.total_seconds &&
    !o.notes_text?.trim() &&
    !o.has_drawing &&
    o.time_entries === 0 &&
    o.subtasks === 0 &&
    o.history === 0 &&
    o.note_assets === 0 &&
    o.dependencies === 0
  )
}

function undoNextRecurrence(deps: StatusChangeDeps, id: number): void {
  const occurrences = deps.getNextOccurrences(id)
  const untouched = occurrences.filter(isUntouchedOccurrence).map((o) => o.id)
  const worked = occurrences.filter((o) => !isUntouchedOccurrence(o)).map((o) => o.id)
  if (worked.length > 0) deps.unlinkRecurrence(worked)
  if (untouched.length > 0) deps.deleteTasks(untouched)
}

export function statusChangeRefusal(
  deps: Pick<StatusChangeDeps, 'getTask'>,
  task: StatusTask,
  status: TaskStatus
): string | null {
  if (status === 'executando' && task.is_blocked) return BLOCKED_TASK_MESSAGE
  if (status === 'finalizada' && task.parent_task_id) {
    if (deps.getTask(task.parent_task_id)?.is_blocked) return BLOCKED_PARENT_MESSAGE
  }
  return null
}

function stopTimerIfRunning(deps: StatusChangeDeps, task: StatusTask): void {
  if (task.is_running) deps.stopTimer(task.id)
}

export function applyStatusChange(deps: StatusChangeDeps, id: number, status: TaskStatus): void {
  const task = deps.getTask(id)
  if (!task) return

  const refusal = statusChangeRefusal(deps, task, status)
  if (refusal) throw new Error(refusal)

  const previousStatus = task.status
  if (status !== 'executando') stopTimerIfRunning(deps, task)
  deps.updateTaskStatus(id, status)

  const recurs = Boolean(task.recurrence_rule) && !task.parent_task_id
  if (status === 'finalizada' && previousStatus !== 'finalizada') {
    if (recurs) {
      const next = deps.createNextRecurrence(id)
      if (next) deps.syncCalendar([next.id])
    }
    for (const dependentId of deps.getTaskDependents(id)) {
      const dependent = deps.getTask(dependentId)
      if (dependent && !dependent.is_blocked) deps.notifyUnblocked(dependentId, dependent.name)
    }
  } else if (status !== 'finalizada' && previousStatus === 'finalizada' && recurs) {
    undoNextRecurrence(deps, id)
  }

  deps.autoSync(id)
}

export interface StartTimerDeps extends StatusChangeDeps {
  hasOpenEntry: (id: number) => boolean
  startTimer: (id: number) => void
}

export function startTaskTimer(deps: StartTimerDeps, id: number): boolean {
  const task = deps.getTask(id)
  if (!task) return false

  if (task.status !== 'executando') {
    applyStatusChange(deps, id, 'executando')
  } else {
    const refusal = statusChangeRefusal(deps, task, 'executando')
    if (refusal) throw new Error(refusal)
  }

  if (deps.hasOpenEntry(id)) return false
  deps.startTimer(id)
  return true
}
