export const TEAM_DEFAULT_LIMITS = {
  max_delegation_depth: 3,
  max_delegations_per_run: 10,
  run_budget_usd: 5
}

export interface OrgMember {
  id: number
  team_id: number
  reports_to_member_id: number | null
}

export function teamLeader<T extends OrgMember>(members: T[], teamId: number): T | undefined {
  return members.find((m) => m.team_id === teamId && m.reports_to_member_id === null)
}

export function directReports<T extends OrgMember>(members: T[], id: number): T[] {
  return members.filter((m) => m.reports_to_member_id === id)
}

function bossChain(members: OrgMember[], id: number): number[] {
  const byId = new Map(members.map((m) => [m.id, m]))
  const chain: number[] = []
  let current = byId.get(id)?.reports_to_member_id ?? null
  while (current !== null && !chain.includes(current)) {
    chain.push(current)
    current = byId.get(current)?.reports_to_member_id ?? null
  }
  return chain
}

/** 0 = líder. */
export function memberDepth(members: OrgMember[], id: number): number {
  return bossChain(members, id).length
}

export function canDelegateTo(members: OrgMember[], fromId: number, toId: number): boolean {
  return members.some((m) => m.id === toId && m.reports_to_member_id === fromId)
}

/** Devolve o motivo da recusa, ou null. `member.id` é null para membro novo. */
export function checkReportsTo(
  members: OrgMember[],
  member: { id: number | null; team_id: number },
  reportsTo: number | null
): string | null {
  if (reportsTo === null) {
    const leader = teamLeader(
      members.filter((m) => m.id !== member.id),
      member.team_id
    )
    return leader ? 'O time já tem um líder: só um membro fica no topo.' : null
  }
  const boss = members.find((m) => m.id === reportsTo)
  if (!boss) return 'Chefe não encontrado.'
  if (boss.team_id !== member.team_id) return 'O chefe precisa ser do mesmo time.'
  if (
    member.id !== null &&
    (reportsTo === member.id || bossChain(members, reportsTo).includes(member.id))
  ) {
    return 'Ligação recusada: fecharia um ciclo no organograma.'
  }
  return null
}

/** Ao apagar, os subordinados passam ao chefe do membro; o líder com subordinados não sai. */
export function checkMemberRemoval(members: OrgMember[], id: number): string | null {
  const member = members.find((m) => m.id === id)
  if (!member) return 'Membro não encontrado.'
  if (member.reports_to_member_id === null && directReports(members, id).length > 0) {
    return 'O líder tem subordinados: promova outro membro a líder antes de apagar.'
  }
  return null
}
