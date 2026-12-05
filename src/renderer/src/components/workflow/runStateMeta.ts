import {
  Ban,
  CircleCheck,
  CirclePause,
  CirclePlay,
  CircleX,
  Clock,
  type LucideIcon
} from 'lucide-react'
import type { WorkflowRunStatus } from '@shared/types'
import { CATEGORY_COLORS, STATUS_COLORS } from '@renderer/theme/semantic'

export const RUN_STATES: Record<
  WorkflowRunStatus,
  { label: string; icon: LucideIcon; colors: (typeof STATUS_COLORS)['inbox'] }
> = {
  fila: { label: 'Na fila', icon: Clock, colors: STATUS_COLORS.inbox },
  rodando: { label: 'Rodando', icon: CirclePlay, colors: STATUS_COLORS.executando },
  pausada: { label: 'Pausada', icon: CirclePause, colors: STATUS_COLORS.aguardando },
  ok: { label: 'Concluída', icon: CircleCheck, colors: STATUS_COLORS.finalizada },
  falhou: { label: 'Falhou', icon: CircleX, colors: CATEGORY_COLORS.urgente },
  cancelada: { label: 'Cancelada', icon: Ban, colors: STATUS_COLORS.inbox }
}
