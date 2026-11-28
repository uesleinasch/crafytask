import { useEffect, useState } from 'react'
import type { Task } from '@shared/types'

export type ParentTaskState = Task | 'loading' | 'missing' | null

export function useParentTask(parentId: number | null | undefined): ParentTaskState {
  const [parent, setParent] = useState<ParentTaskState>(null)

  useEffect(() => {
    if (!parentId) {
      setParent(null)
      return
    }
    setParent('loading')
    let alive = true
    const load = (): void => {
      window.api
        .getTask(parentId)
        .then((task) => {
          if (alive) setParent(task ?? 'missing')
        })
        .catch((error) => {
          console.error(error)
          if (alive) setParent('missing')
        })
    }
    load()
    const off = window.api.onTasksRefresh(load)
    return () => {
      alive = false
      off()
    }
  }, [parentId])

  return parent
}
