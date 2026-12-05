import { useEffect, useState } from 'react'

/** undefined enquanto carrega; null quando o id não existe. */
export function useCatalogItem<T>(
  id: number | null,
  get: (id: number) => Promise<T>
): T | null | undefined {
  const [item, setItem] = useState<{ id: number; value: T | null } | null>(null)

  useEffect(() => {
    if (id === null) return
    const load = (): void =>
      void get(id).then(
        (value) => setItem({ id, value }),
        () => setItem({ id, value: null })
      )
    load()
    return window.api.onWorkflowsRefresh(load)
  }, [id, get])

  return item && item.id === id ? item.value : undefined
}
