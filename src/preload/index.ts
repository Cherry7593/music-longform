import { contextBridge, ipcRenderer } from 'electron'
import type { IPCResult } from '../shared/types'
import { workbenchArity, workbenchChangedChannel, workbenchChannel, type WorkbenchMethod } from '../shared/workbench-ipc'
import type { WorkbenchAPI } from '../shared/workbench-types'

// Only these closed-over channels cross the bridge; the renderer cannot supply one.
const methods = Object.fromEntries((Object.keys(workbenchArity) as WorkbenchMethod[]).map(method => {
  const channel = workbenchChannel(method), length = workbenchArity[method]
  return [method, async (...input: unknown[]) => {
    const args = Array.from({ length }, (_, i) => input[i])
    const result: IPCResult<unknown> = await ipcRenderer.invoke(channel, ...args)
    if (!result.ok) throw new Error(result.error)
    return result.value
  }]
})) as Pick<WorkbenchAPI, WorkbenchMethod>

const api: WorkbenchAPI = {
  ...methods,
  onChanged(listener) {
    const handler = () => listener()
    ipcRenderer.on(workbenchChangedChannel, handler)
    return () => { ipcRenderer.removeListener(workbenchChangedChannel, handler) }
  }
}
contextBridge.exposeInMainWorld('canvas', api)
