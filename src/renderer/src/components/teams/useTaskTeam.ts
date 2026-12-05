import { useEffect, useState } from 'react'
import type { TaskTeamState, TeamEntryWorkflow, TeamMember } from '@shared/types'
import { groupIntakes, type Intake } from './teamWork'

export interface TaskTeam {
  state: TaskTeamState
  intake: Intake | null
  entries: TeamEntryWorkflow[]
  members: TeamMember[]
}

/** Time da tarefa, o recebimento mais recente e os workflows de entrada; null sem time. */
export function useTaskTeam(taskId: number, teamId: number | null): TaskTeam | null {
  const [data, setData] = useState<TaskTeam | null>(null)

  useEffect(() => {
    setData(null)
    if (teamId == null) return
    let stale = false
    const reload = (): void =>
      void Promise.all([
        window.api.taskTeamState(taskId),
        window.api.teamIntakePreview(teamId),
        window.api.listMembers(teamId)
      ])
        .then(([state, entries, members]) => {
          if (stale) return
          setData(
            state && {
              state,
              intake: groupIntakes([], state.intake)[0] ?? null,
              entries,
              members
            }
          )
        })
        .catch((error) => console.error('Falha ao carregar o time da tarefa:', error))
    reload()
    const offTasks = window.api.onTasksRefresh(reload)
    const offRefresh = window.api.onWorkflowsRefresh(reload)
    const offRun = window.api.onWorkflowRunEvent((event) => {
      if (event.text === undefined) reload()
    })
    return () => {
      stale = true
      offTasks()
      offRefresh()
      offRun()
    }
  }, [taskId, teamId])

  return data
}
