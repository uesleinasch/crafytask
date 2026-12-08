import type { TaskDirChange } from '@shared/types'

export interface TaskDirGroup {
  from: string
  to: string
  runs: TaskDirChange[]
}

export function groupTaskDirChanges(changes: TaskDirChange[]): TaskDirGroup[] {
  const groups: TaskDirGroup[] = []
  for (const change of changes) {
    const group = groups.find((g) => g.from === change.from && g.to === change.to)
    if (group) group.runs.push(change)
    else groups.push({ from: change.from, to: change.to, runs: [change] })
  }
  return groups
}
