import { useCallback, useEffect, useRef, useState } from 'react'
import { useErrorBoundary } from 'react-error-boundary'
import type { Workflow, WorkflowRunDetail, WorkflowRunSummary } from '@shared/types'

const RELOAD_MS = 150
const LOG_RELOAD_MS = 400

export interface UseWorkflowRunReturn {
  run: WorkflowRunDetail | null | undefined
  workflow: Workflow | null
  intake: WorkflowRunSummary[]
  active: WorkflowRunSummary[]
  reload: () => void
}

export function useWorkflowRun(id: number | null): UseWorkflowRunReturn {
  const [run, setRun] = useState<WorkflowRunDetail | null | undefined>(undefined)
  const [workflow, setWorkflow] = useState<Workflow | null>(null)
  const [intake, setIntake] = useState<WorkflowRunSummary[]>([])
  const [active, setActive] = useState<WorkflowRunSummary[]>([])
  const { showBoundary } = useErrorBoundary()

  const load = useCallback(async () => {
    if (id === null) return setRun(null)
    let detail: WorkflowRunDetail
    try {
      detail = await window.api.getWorkflowRun(id)
    } catch (error) {
      // acoplado ao texto de required() em src/main/workflowService.ts
      if (/não encontrad/.test(String(error))) return setRun(null)
      throw error
    }
    const [wf, siblings, running] = await Promise.all([
      window.api.getWorkflow(detail.workflow_id).catch(() => null),
      detail.intake_id !== null
        ? window.api.listWorkflowRuns({ intake_id: detail.intake_id })
        : Promise.resolve([]),
      detail.status === 'fila'
        ? window.api.listWorkflowRuns({ status: ['rodando', 'pausada'] })
        : Promise.resolve([])
    ])
    setRun(detail)
    setWorkflow(wf)
    setIntake(siblings)
    setActive(running)
  }, [id])

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reload = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      load().catch(showBoundary)
    }, RELOAD_MS)
  }, [load, showBoundary])

  useEffect(() => {
    setRun(undefined)
    load().catch(showBoundary)
    const off = window.api.onWorkflowRunEvent((event) => {
      if (event.text === undefined) reload()
    })
    const offRefresh = window.api.onWorkflowsRefresh(reload)
    return () => {
      off()
      offRefresh()
      if (timer.current) clearTimeout(timer.current)
    }
  }, [load, reload, showBoundary])

  return { run, workflow, intake, active, reload }
}

export function useStepLog(runId: number, stepId: number | null): string | null | undefined {
  const [raw, setRaw] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    if (stepId === null) return setRaw(null)
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = (): void =>
      void window.api
        .getWorkflowRunLog(runId, stepId)
        .then((text) => alive && setRaw(text))
        .catch(() => alive && setRaw(null))
    setRaw(undefined)
    load()
    const off = window.api.onWorkflowRunEvent((event) => {
      if (event.run_id !== runId || event.step_id !== stepId || timer) return
      timer = setTimeout(() => {
        timer = null
        load()
      }, LOG_RELOAD_MS)
    })
    return () => {
      alive = false
      off()
      if (timer) clearTimeout(timer)
    }
  }, [runId, stepId])

  return raw
}
