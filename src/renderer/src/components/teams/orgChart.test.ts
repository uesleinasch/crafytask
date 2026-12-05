import { describe, expect, it } from 'vitest'
import type { Agent } from '@shared/types'
import {
  addMember,
  arrangeIfStacked,
  canSave,
  linkMember,
  makeLeader,
  orgGraph,
  orgIssues,
  orgLevels,
  orgPayload,
  removeMember,
  type OrgDraft
} from './orgChart'

const m = (
  id: number,
  role: string,
  boss: number | null,
  extra: Partial<OrgDraft> = {}
): OrgDraft => ({
  id,
  team_id: 1,
  role,
  responsibility: '',
  agent_id: 7,
  reports_to_member_id: boss,
  can_delegate: false,
  pos_x: id * 300,
  pos_y: 0,
  workflow_ids: [],
  ...extra
})

// Tech Lead → Backend → QA; Tech Lead → Frontend.
const org = [m(1, 'Tech Lead', null), m(2, 'Backend', 1), m(3, 'QA', 2), m(4, 'Frontend', 1)]
const agents = [{ id: 7 } as Agent]
const bossOf = (members: OrgDraft[], id: number): number | null | undefined =>
  members.find((x) => x.id === id)?.reports_to_member_id

describe('orgGraph', () => {
  it('liga a base do chefe ao topo do subordinado', () => {
    const graph = orgGraph(org)
    expect(graph.nodes[1]).toMatchObject({
      id: '2',
      type: 'membro',
      title: 'Backend',
      member_id: 2
    })
    expect(graph.edges).toContainEqual({ id: 'r3', source: '2', target: '3' })
    expect(graph.edges).toHaveLength(3)
    expect(orgLevels(org)).toBe(2)
  })
})

describe('linkMember', () => {
  it('troca o chefe e diz quem era o anterior', () => {
    const result = linkMember(org, 4, 3)
    expect(result && 'members' in result && bossOf(result.members, 3)).toBe(4)
    expect(result && 'message' in result && result.message).toMatch(/antes: Backend/)
  })

  it('recusa ciclo e ligar alguém acima do líder; ignora o que não muda', () => {
    expect(linkMember(org, 3, 2)).toMatchObject({ error: expect.stringMatching(/ciclo/) })
    expect(linkMember(org, 2, 1)).toMatchObject({
      error: expect.stringMatching(/líder fica no topo/)
    })
    expect(linkMember(org, 1, 2)).toBeNull()
  })
})

describe('makeLeader e removeMember', () => {
  it('o novo líder sobe e o antigo passa a responder a ele', () => {
    const result = makeLeader(org, 2)
    if (!result || 'error' in result) throw new Error('esperava mudança')
    expect(bossOf(result.members, 2)).toBeNull()
    expect(bossOf(result.members, 1)).toBe(2)
    expect(makeLeader(org, 1)).toBeNull()
  })

  it('apagar passa os subordinados ao chefe e recusa o líder com subordinados', () => {
    const result = removeMember(org, 2)
    if ('error' in result) throw new Error(result.error)
    expect(bossOf(result.members, 3)).toBe(1)
    expect(result.message).toMatch(/passa a responder a Tech Lead/)
    expect(removeMember(org, 1)).toMatchObject({ error: expect.stringMatching(/líder/) })
  })
})

describe('addMember, problemas e gravação', () => {
  it('o membro novo ganha id negativo e responde ao líder; o primeiro vira líder', () => {
    const { members, member } = addMember(org, 1, { role: '', agent_id: null, x: 10, y: 30 })
    expect(member).toMatchObject({ id: -1, reports_to_member_id: 1, pos_x: 16, pos_y: 32 })
    expect(addMember(members, 1, { role: 'X', agent_id: 7, x: 0, y: 0 }).member.id).toBe(-2)
    expect(
      addMember([], 1, { role: 'X', agent_id: 7, x: 0, y: 0 }).member.reports_to_member_id
    ).toBeNull()

    expect(orgIssues(members, agents).map((i) => i.message)).toEqual([
      'O cargo está vazio.',
      'Escolha o agente deste cargo.'
    ])
    expect(canSave(members)).toBe(false)
    expect(canSave(org)).toBe(true)
  })

  it('aponta time sem líder, membro sem chefe e quem delega sem ninguém abaixo', () => {
    expect(orgIssues([m(1, 'A', 2), m(2, 'B', 1)], agents)[0].message).toMatch(/não tem líder/)
    const orphan = orgIssues([m(1, 'A', null), m(2, 'B', null, { can_delegate: true })], agents)
    expect(orphan).toEqual([
      expect.objectContaining({ node_id: '2', message: expect.stringMatching(/Sem chefe/) }),
      expect.objectContaining({ level: 'aviso', node_id: '2' })
    ])
  })

  it('traduz os ids novos já gravados', () => {
    const draft = [m(1, 'A', null), m(-1, 'B', 1), m(-2, 'C', -1)]
    const payload = orgPayload(draft, new Map([[-1, 40]]))
    expect(payload.map((p) => [p.id, p.reports_to_member_id])).toEqual([
      [1, null],
      [40, 1],
      [-2, 40]
    ])
    expect(payload[0]).not.toHaveProperty('team_id')
  })

  it('organiza só quando todos estão empilhados', () => {
    const stacked = org.map((x) => ({ ...x, pos_x: 0, pos_y: 0 }))
    const arranged = arrangeIfStacked(stacked)
    expect(new Set(arranged.map((x) => `${x.pos_x},${x.pos_y}`)).size).toBe(4)
    expect(arranged[0].pos_y).toBeLessThan(arranged[2].pos_y)
    expect(arrangeIfStacked(org)).toBe(org)
  })
})
