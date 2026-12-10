import { ipcMain } from 'electron'
import { z } from 'zod'
import { effectiveWorkingDir } from '@shared/workingDir'
import { getTask } from './database'
import { readDiff, readStatus } from './git'

const ID = z.number().int().positive()

const DIFF_REQUEST = z
  .object({
    path: z.string().min(1).max(4096),
    staged: z.boolean(),
    from: z.string().min(1).max(4096).optional(),
    untracked: z.boolean().optional()
  })
  .strict()

export function resolveRepo(taskId: number): string | null {
  const task = getTask(taskId)
  if (!task) throw new Error(`Tarefa #${taskId} não encontrada.`)
  return effectiveWorkingDir(task).dir
}

export function registerGitIpc(): void {
  ipcMain.handle('git:status', (_, taskId: unknown) => readStatus(resolveRepo(ID.parse(taskId))))
  ipcMain.handle('git:diff', (_, taskId: unknown, request: unknown) =>
    readDiff(resolveRepo(ID.parse(taskId)), DIFF_REQUEST.parse(request))
  )
}
