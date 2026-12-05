import { useCallback, useRef, useState } from 'react'
import { App } from 'antd'
import { errorMessage } from '@renderer/components/settings/settingsStatus'

export type SaveState = 'saved' | 'dirty' | 'saving'

export interface UseSaveState {
  state: SaveState
  markDirty: () => void
  track: (write: Promise<unknown>) => Promise<void>
}

export function useSaveState(): UseSaveState {
  const { message } = App.useApp()
  const [state, setState] = useState<SaveState>('saved')
  const pending = useRef(0)
  const track = useCallback(
    async (write: Promise<unknown>) => {
      pending.current += 1
      setState('saving')
      try {
        await write
        pending.current -= 1
        if (pending.current === 0) setState('saved')
      } catch (error) {
        pending.current -= 1
        setState('dirty')
        message.error(`Não consegui salvar: ${errorMessage(error)}`)
      }
    },
    [message]
  )
  const markDirty = useCallback(() => setState('dirty'), [])
  return { state, markDirty, track }
}
