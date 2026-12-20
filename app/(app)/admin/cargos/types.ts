export type WorkerPositionCatalogRow = {
  id: string
  code: string
  name: string
  isActive: boolean
  needsReview: boolean
  isSystem: boolean
  /** Clases de licencia que exige el cargo (basta una); vacío = no exige una en particular. */
  requiredLicenseClasses: string[]
  workerCount: number
  /** D4: por qué el código no se puede cambiar (tiene trabajadores), o `null` si es libre. */
  codeLockReason?: string | null
  aliases: Array<{ id: string; alias: string }>
  capabilities: Array<{ id: string; code: string; name: string }>
}

export type WorkerCapabilityCatalogRow = {
  id: string
  code: string
  name: string
  description: string | null
  isActive: boolean
  positionCount: number
  overrideCount: number
  /** D4: por qué el código no se puede cambiar (en uso), o `null` si es libre. */
  codeLockReason?: string | null
}

export type WorkerPositionOption = Pick<
  WorkerPositionCatalogRow,
  "id" | "code" | "name" | "isActive" | "needsReview"
>
