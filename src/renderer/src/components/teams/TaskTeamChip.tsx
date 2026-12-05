import { Tooltip } from 'antd'
import { UsersRound } from 'lucide-react'
import type { Team } from '@shared/types'
import { LiveDot } from '@renderer/components/chips/LiveDot'
import { useThemeSettings } from '@renderer/theme/themeSettings'
import { TeamDot } from './TeamLabel'
import { TASK_QUEUE, type TaskQueueState } from './teamWork'

const ICON = { size: 13, strokeWidth: 2, 'aria-hidden': true } as const

export function TaskTeamChip({
  team,
  state,
  detail,
  maxName = 160,
  onClick
}: {
  team: Pick<Team, 'name' | 'color'> | null
  state: TaskQueueState
  detail: string
  maxName?: number
  onClick: () => void
}): React.JSX.Element {
  const { mode } = useThemeSettings()
  if (!team)
    return (
      <Tooltip title={detail}>
        <button
          type="button"
          className="ct-teamchip muted"
          aria-label="Time: nenhum. Entregar a um time"
          onClick={onClick}
        >
          <span className="ct-teamchip-team">
            <UsersRound {...ICON} />
            Sem time
          </span>
        </button>
      </Tooltip>
    )
  const { label, icon: Icon, colors } = TASK_QUEUE[state]
  const { fg, bg } = colors[mode]
  return (
    <Tooltip
      title={
        <span>
          <b>{team.name}</b> · {label}
          <br />
          {detail}
        </span>
      }
    >
      <button
        type="button"
        className="ct-teamchip"
        aria-label={`Time ${team.name}: ${label}. ${detail}`}
        onClick={onClick}
        style={{ '--ct-tc-max': `${maxName}px` } as React.CSSProperties}
      >
        <span className="ct-teamchip-team">
          <TeamDot color={team.color} />
          <span className="ct-teamchip-name">{team.name}</span>
        </span>
        <span className="ct-teamchip-state" style={{ color: fg, background: bg }}>
          <Icon {...ICON} />
          {label}
          {state === 'andando' && <LiveDot />}
        </span>
      </button>
    </Tooltip>
  )
}
