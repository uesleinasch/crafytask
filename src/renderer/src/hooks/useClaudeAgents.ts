import { useCallback, useMemo } from 'react'
import { App } from 'antd'
import type { Agent, ClaudeItem } from '@shared/types'
import { errorMessage } from '@renderer/components/settings/settingsStatus'
import { unstoredClaudeAgents } from '@renderer/components/workflow/catalog'
import { useClaudeDiscovery } from './useWorkflows'

export interface UseClaudeAgentsReturn {
  found: ClaudeItem[]
  pending: ClaudeItem[]
  adopt: (name: string) => Promise<Agent | null>
}

export function useClaudeAgents(agents: Agent[] | null): UseClaudeAgentsReturn {
  const { message } = App.useApp()
  const { found } = useClaudeDiscovery()
  const pending = useMemo(
    () => unstoredClaudeAgents(agents ?? [], found.agents),
    [agents, found.agents]
  )

  const adopt = useCallback(
    async (name: string): Promise<Agent | null> => {
      const stored = agents?.find((a) => a.source === 'claude' && a.external_name === name)
      if (stored) return stored
      try {
        return await window.api.createAgent({
          name,
          description: found.agents.find((i) => i.name === name)?.description ?? '',
          source: 'claude',
          external_name: name
        })
      } catch (error) {
        message.error(`Não consegui usar o agente ${name}: ${errorMessage(error)}`)
        return null
      }
    },
    [agents, found.agents, message]
  )

  return { found: found.agents, pending, adopt }
}
