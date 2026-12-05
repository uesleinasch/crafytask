import { useCallback, useEffect, useState } from 'react'
import { useErrorBoundary } from 'react-error-boundary'
import type { AgentSkill } from '@shared/types'

export function useSkills(): AgentSkill[] | null {
  const { showBoundary } = useErrorBoundary()
  const [skills, setSkills] = useState<AgentSkill[] | null>(null)

  const load = useCallback(async () => setSkills(await window.api.listSkills()), [])

  useEffect(() => {
    const reload = (): void => void load().catch(showBoundary)
    reload()
    return window.api.onWorkflowsRefresh(reload)
  }, [load, showBoundary])

  return skills
}
