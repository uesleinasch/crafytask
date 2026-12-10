import type { GlobalToken } from 'antd'
import {
  Cable,
  CalendarClock,
  MessageCircleQuestion,
  Monitor,
  RefreshCw,
  ShieldQuestion,
  UsersRound,
  Waypoints,
  type LucideIcon
} from 'lucide-react'
import type { FeedItem, FeedOrigin } from '@shared/types'
import { isFeedPending } from '@renderer/lib/feedView'

export const FEED_ORIGIN_ICON: Record<FeedOrigin, LucideIcon> = {
  workflow: Waypoints,
  time: UsersRound,
  prazo: CalendarClock,
  integracao: RefreshCw,
  mcp: Cable,
  sistema: Monitor
}

export function feedIcon(item: FeedItem): LucideIcon {
  if (item.kind === 'permissao') return ShieldQuestion
  if (item.kind !== 'informativo') return MessageCircleQuestion
  return FEED_ORIGIN_ICON[item.origin]
}

export function feedIconColor(item: FeedItem, token: GlobalToken): string {
  if (isFeedPending(item) || item.tone === 'aviso') return token.colorWarning
  return item.tone === 'erro' ? token.colorError : token.colorTextSecondary
}
