import { useCallback, useEffect, useState } from 'react'
import { useErrorBoundary } from 'react-error-boundary'
import type { TeamSummary } from '@shared/types'

export function useTeams(): TeamSummary[] | null {
  const { showBoundary } = useErrorBoundary()
  const [teams, setTeams] = useState<TeamSummary[] | null>(null)

  const load = useCallback(async () => setTeams(await window.api.listTeams()), [])

  useEffect(() => {
    const reload = (): void => void load().catch(showBoundary)
    reload()
    const offRefresh = window.api.onWorkflowsRefresh(reload)
    const offRun = window.api.onWorkflowRunEvent((event) => {
      if (event.text === undefined) reload()
    })
    return () => {
      offRefresh()
      offRun()
    }
  }, [load, showBoundary])

  return teams
}
