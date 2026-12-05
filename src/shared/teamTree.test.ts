import { describe, expect, it } from 'vitest'
import {
  canDelegateTo,
  checkMemberRemoval,
  checkOrg,
  checkReportsTo,
  directReports,
  memberDepth,
  teamLeader,
  type OrgMember
} from './teamTree'

// 1 (líder) → 2 → 3; 1 → 4. Time 2: 10 (líder).
const members: OrgMember[] = [
  { id: 1, team_id: 1, reports_to_member_id: null },
  { id: 2, team_id: 1, reports_to_member_id: 1 },
  { id: 3, team_id: 1, reports_to_member_id: 2 },
  { id: 4, team_id: 1, reports_to_member_id: 1 },
  { id: 10, team_id: 2, reports_to_member_id: null }
]

describe('teamTree', () => {
  it('acha líder, subordinados diretos e profundidade', () => {
    expect(teamLeader(members, 1)?.id).toBe(1)
    expect(teamLeader(members, 3)).toBeUndefined()
    expect(directReports(members, 1).map((m) => m.id)).toEqual([2, 4])
    expect(memberDepth(members, 1)).toBe(0)
    expect(memberDepth(members, 3)).toBe(2)
  })

  it('delega só para subordinado direto', () => {
    expect(canDelegateTo(members, 1, 2)).toBe(true)
    expect(canDelegateTo(members, 1, 3)).toBe(false)
    expect(canDelegateTo(members, 2, 1)).toBe(false)
  })

  it('recusa segundo líder, mas aceita o primeiro e o próprio líder no topo', () => {
    expect(checkReportsTo(members, { id: null, team_id: 1 }, null)).toMatch(/já tem um líder/)
    expect(checkReportsTo(members, { id: 4, team_id: 1 }, null)).toMatch(/já tem um líder/)
    expect(checkReportsTo(members, { id: 1, team_id: 1 }, null)).toBeNull()
    expect(checkReportsTo(members, { id: null, team_id: 3 }, null)).toBeNull()
  })

  it('recusa ciclo e chefe de si mesmo', () => {
    expect(checkReportsTo(members, { id: 1, team_id: 1 }, 3)).toMatch(/ciclo/)
    expect(checkReportsTo(members, { id: 2, team_id: 1 }, 2)).toMatch(/ciclo/)
    expect(checkReportsTo(members, { id: 4, team_id: 1 }, 3)).toBeNull()
  })

  it('recusa chefe de outro time ou inexistente', () => {
    expect(checkReportsTo(members, { id: null, team_id: 1 }, 10)).toMatch(/mesmo time/)
    expect(checkReportsTo(members, { id: null, team_id: 1 }, 99)).toMatch(/não encontrado/)
  })

  it('recusa apagar líder com subordinados; os outros saem', () => {
    expect(checkMemberRemoval(members, 1)).toMatch(/líder/)
    expect(checkMemberRemoval(members, 2)).toBeNull()
    expect(checkMemberRemoval(members, 10)).toBeNull()
    expect(checkMemberRemoval(members, 99)).toMatch(/não encontrado/)
  })
})

describe('checkOrg', () => {
  const team1 = members.filter((m) => m.team_id === 1)
  const m = (id: number, boss: number | null): OrgMember => ({
    id,
    team_id: 1,
    reports_to_member_id: boss
  })

  it('aceita a árvore válida e o time vazio', () => {
    expect(checkOrg(team1)).toBeNull()
    expect(checkOrg([])).toBeNull()
  })

  it('recusa sem líder, dois no topo, chefe ausente e ciclo', () => {
    expect(checkOrg([m(1, 2), m(2, 1)])).toMatch(/não tem líder/)
    expect(checkOrg([m(1, null), m(2, null)])).toMatch(/topo/)
    expect(checkOrg([m(1, null), m(2, 9)])).toMatch(/não encontrado/)
    expect(checkOrg([m(1, null), m(2, 3), m(3, 2)])).toMatch(/ciclo/)
  })
})
