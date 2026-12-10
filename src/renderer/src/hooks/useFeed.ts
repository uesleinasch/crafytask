import type { FeedCounts, FeedItem, FeedListFilters } from '@shared/types'
import { useLiveLoad } from './useLiveLoad'

export function useFeedCounts(): FeedCounts | undefined {
  return useLiveLoad('counts', () => window.api.getFeedCounts(), {
    what: 'o Feed',
    on: { feed: true },
    firstError: 'state'
  }).data
}

export interface UseFeedReturn {
  items: FeedItem[] | undefined
  error: unknown
  reload: () => void
}

export function useFeed(filters: FeedListFilters | null): UseFeedReturn {
  const { data, error, reload } = useLiveLoad(
    filters && JSON.stringify(filters),
    () => window.api.listFeed(filters ?? undefined),
    { what: 'o Feed', on: { feed: true }, firstError: 'state' }
  )
  return { items: data, error, reload }
}
