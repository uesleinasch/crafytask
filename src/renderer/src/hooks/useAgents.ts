import { useCallback, useEffect, useState } from 'react'
import { useErrorBoundary } from 'react-error-boundary'
import type { Agent, AgentUsage } from '@shared/types'

export interface UseAgentsReturn {
  agents: Agent[] | null
  usage: Map<number, AgentUsage>
}

export function useAgents(): UseAgentsReturn {
  const { showBoundary } = useErrorBoundary()
  const [agents, setAgents] = useState<Agent[] | null>(null)
  const [usage, setUsage] = useState<Map<number, AgentUsage>>(new Map())

  const load = useCallback(async () => {
    const [list, used] = await Promise.all([window.api.listAgents(), window.api.listAgentUsage()])
    setAgents(list)
    setUsage(new Map(used.map((u) => [u.agent_id, u])))
  }, [])

  useEffect(() => {
    const reload = (): void => void load().catch(showBoundary)
    reload()
    return window.api.onWorkflowsRefresh(reload)
  }, [load, showBoundary])

  return { agents, usage }
}
