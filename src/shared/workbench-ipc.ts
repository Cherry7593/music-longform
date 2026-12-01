import type { WorkbenchAPI } from './workbench-types'

export type WorkbenchMethod = Exclude<keyof WorkbenchAPI, 'onChanged'>
const prefix = 'canvas:workbench:'
export const workbenchChannel = (method: WorkbenchMethod): string => prefix + method
export const workbenchChangedChannel = prefix + 'changed'

// Required counts optional slots too: addEntry always sends copyId, even when undefined.
export const workbenchArity = {
  bootstrap: 0, createGenerationProject: 0, updateGenerationProject: 2,
  generationProjectImpact: 1, deleteGenerationProject: 1, addEntry: 3,
  createPromptEntries: 1, promptImportStatus: 1, savePromptTemplate: 1,
  updateEntry: 4, deleteEntry: 1, submitEntries: 1, stopGeneration: 1,
  resumeRequest: 1, abandonRequest: 1,
  listApis: 0, saveApi: 1, apiImpact: 1, deleteApi: 1, testApi: 1, getAceStepModels: 0,
  createCompositionProject: 0, updateCompositionProject: 3, compositionProjectImpact: 1,
  deleteCompositionProject: 1, planComposition: 2, reviseCompositionPlan: 3, startComposition: 2,
  pauseBatch: 1, continueBatch: 1, cancelBatch: 1, cancelRenderJob: 2, cancelComposition: 1,
  getAssets: 0, refreshAssets: 0, importAssets: 1, renameAsset: 2, assetImpact: 1,
  deleteAsset: 1, exportAsset: 1, revealAsset: 1, updateSettings: 1, chooseMediaRoot: 0,
  checkVideoTools: 0, chooseFFmpeg: 0, resetFFmpeg: 0, getDiagnostics: 1, copyDiagnostic: 1
} satisfies { [K in WorkbenchMethod]: Required<Parameters<WorkbenchAPI[K]>>['length'] }
