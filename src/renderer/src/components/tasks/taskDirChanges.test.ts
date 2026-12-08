import { describe, expect, it } from 'vitest'
import { groupTaskDirChanges } from './taskDirChanges'

describe('groupTaskDirChanges', () => {
  it('junta as execuções que vão da mesma pasta para a mesma pasta, na ordem', () => {
    const run = (
      run_id: number,
      from: string,
      to: string
    ): Parameters<typeof groupTaskDirChanges>[0][number] => ({
      run_id,
      workflow: 'W',
      team: null,
      from,
      to
    })
    expect(
      groupTaskDirChanges([run(1, '/a', '/b'), run(2, '/w', '/b'), run(3, '/a', '/b')])
    ).toEqual([
      { from: '/a', to: '/b', runs: [run(1, '/a', '/b'), run(3, '/a', '/b')] },
      { from: '/w', to: '/b', runs: [run(2, '/w', '/b')] }
    ])
    expect(groupTaskDirChanges([])).toEqual([])
  })
})
