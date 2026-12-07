import { useCallback, useEffect, useState } from 'react'
import { localDateString } from '@shared/dueState'
import { teamQueueIndicator } from '@renderer/components/teams/teamWork'
import { subscribeLive } from '@renderer/hooks/useLiveLoad'
import { isWeeklyReviewOverdue } from './navigation'

export interface NavCounts {
  inbox: number
  today: number
  activeProjects: number
  reviewOverdue: boolean
  pausedRuns: number
  teamQueue: ReturnType<typeof teamQueueIndicator>
}

const EMPTY: NavCounts = {
  inbox: 0,
  today: 0,
  activeProjects: 0,
  reviewOverdue: false,
  pausedRuns: 0,
  teamQueue: null
}

export function useNavCounts(pathname: string): NavCounts {
  const [counts, setCounts] = useState<Omit<NavCounts, 'pausedRuns' | 'teamQueue'>>(EMPTY)
  const [pausedRuns, setPausedRuns] = useState(0)
  const [teamQueue, setTeamQueue] = useState<NavCounts['teamQueue']>(null)

  const load = useCallback(async (): Promise<void> => {
    try {
      const now = new Date()
      const [inbox, todayTasks, projects, reviews] = await Promise.all([
        window.api.countTasks({ status: 'inbox' }),
        window.api.getTasksForDate(localDateString(now)),
        window.api.listProjects('active'),
        window.api.listWeeklyReviews()
      ])
      setCounts({
        inbox,
        today: todayTasks.filter((task) => task.status !== 'finalizada').length,
        activeProjects: projects.length,
        reviewOverdue: isWeeklyReviewOverdue(reviews, now)
      })
    } catch (error) {
      console.error('Falha ao carregar os contadores da navegação:', error)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, pathname])

  useEffect(() => subscribeLive({ tasks: true }, () => void load()), [load])

  useEffect(() => {
    const loadPaused = (): void =>
      void window.api
        .listWorkflowRuns({ status: ['pausada'] })
        .then((runs) => setPausedRuns(runs.length))
        .catch((error) => console.error('Falha ao contar as execuções pausadas:', error))
    const loadTeams = (): void =>
      void window.api
        .teamQueueCounts()
        .then((counts) => setTeamQueue(teamQueueIndicator(counts)))
        .catch((error) => console.error('Falha ao contar as filas dos times:', error))
    const loadRuns = (): void => {
      loadPaused()
      loadTeams()
    }
    loadRuns()
    return subscribeLive({ workflows: true, runs: true }, loadRuns)
  }, [])

  return { ...counts, pausedRuns, teamQueue }
}
