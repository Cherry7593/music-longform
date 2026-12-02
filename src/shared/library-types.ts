import type { z } from 'zod'
import type {
  batchAssetSchema, batchGroupInputSchema, batchGroupSchema, batchJobSchema,
  batchOptionsSchema, batchPlanSchema, batchRequestSchema, videoBatchSchema
} from './batch-schemas'

export type LibraryKind = 'audio' | 'image'
export interface LibraryOrigin {
  type: 'import' | 'project'
  name: string
  projectId?: string
  assetId?: string
  provider?: string
  model?: string
  prompt?: string
}
/** Disk-backed metadata only; paths are resolved by the main process using registered IDs. */
export interface LibraryItem {
  id: string
  kind: LibraryKind
  name: string
  createdAt: string
  sha256?: string
  bytes?: number
  format?: string
  durationSeconds?: number
  width?: number
  height?: number
  available: boolean
  problem?: string
  origins: LibraryOrigin[]
}
export interface AssetUsage {
  id: string
  ownerId: string
  kind: 'batch' | 'project'
  name: string
  finishedAt: string
  durationSeconds: number
}
export interface LibraryAsset extends LibraryItem {
  usages: AssetUsage[]
  queuedCount: number
  historyUncertain: boolean
}
export interface LibraryConfig { version: 1; root: string; generationProjectId?: string }
export interface LibrarySnapshot { assets: LibraryAsset[]; config: LibraryConfig; warnings: string[] }
export interface ImportEntry { name: string; status: 'imported' | 'duplicate' | 'failed'; assetId?: string; error?: string }
export interface ImportResult { entries: ImportEntry[]; cancelled: boolean }
export type BatchOptions = z.output<typeof batchOptionsSchema>
export type BatchRequest = z.output<typeof batchRequestSchema>
export type BatchGroupInput = z.output<typeof batchGroupInputSchema>
export type BatchGroup = z.output<typeof batchGroupSchema>
export type BatchAssetSnapshot = z.output<typeof batchAssetSchema>
export type BatchPlan = z.output<typeof batchPlanSchema>
export type BatchVideoJob = z.output<typeof batchJobSchema>
export type BatchJobStatus = BatchVideoJob['status']
export type VideoBatch = z.output<typeof videoBatchSchema>
export interface ExportReceipt {
  version: 1
  id: string
  ownerId: string
  kind: 'batch' | 'project'
  name: string
  state: 'prepared' | 'committed'
  finishedAt: string
  durationSeconds: number
  assetIds: string[]
  directory: string
  fileName: string
  sha256: string
  bytes: number
}
