import type { AgentSkill } from '@shared/types'
import { useLiveLoad } from './useLiveLoad'

const listSkills = (): Promise<AgentSkill[]> => window.api.listSkills()

export function useSkills(): AgentSkill[] | null {
  return (
    useLiveLoad('skills', listSkills, { what: 'as skills', on: { workflows: true } }).data ?? null
  )
}
