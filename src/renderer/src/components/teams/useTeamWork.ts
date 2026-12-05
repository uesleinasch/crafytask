import { useEffect, useMemo, useState } from 'react'
import { useErrorBoundary } from 'react-error-boundary'
import type { Task, TeamQueueRun, WorkflowRunSummary } from '@shared/types'
import { groupIntakes, type Intake } from './teamWork'

const HISTORY_LIMIT = 200

export interface TeamWork {
  tasks: Task[]
  intakes: Intake[]
}

export function useTeamWork(teamId: number): TeamWork | null {
  const { showBoundary } = useErrorBoundary()
  const [data, setData] = useState<{
    tasks: Task[]
    queue: TeamQueueRun[]
    history: WorkflowRunSummary[]
  } | null>(null)

  useEffect(() => {
    let stale = false
    const reload = (): void =>
      void Promise.all([
        window.api.listTasks({ teamId, status: 'all', sort: 'updated' }),
        window.api.teamQueue(teamId),
        window.api.listWorkflowRuns({ team_id: teamId, limit: HISTORY_LIMIT })
      ])
        .then(([tasks, queue, history]) => {
          if (!stale) setData({ tasks, queue, history })
        })
        .catch(showBoundary)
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
  }, [teamId, showBoundary])

  return useMemo(
    () => data && { tasks: data.tasks, intakes: groupIntakes(data.history, data.queue) },
    [data]
  )
}
