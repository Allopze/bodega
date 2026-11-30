"use client"

// Índice de los diálogos de la OT. Cada diálogo vive en `ot-action-dialogs/` (un archivo por diálogo); este archivo sólo reexporta.

export type { OtBase, DialogProps } from "./ot-action-dialogs/use-ot-action"
export { chileNowLocal } from "./ot-action-dialogs/ot-clock"
export { STALE_OPEN_NOTICE, useDiscardGuard } from "./ot-action-dialogs/use-ot-action"
export { DiscardConfirm } from "./ot-action-dialogs/parts"
export { AssignDialog } from "./ot-action-dialogs/assign-dialog"
export { EntryDialog } from "./ot-action-dialogs/entry-dialog"
export { EstimateDialog } from "./ot-action-dialogs/estimate-dialog"
export { ItemsDialog } from "./ot-action-dialogs/items-dialog"
export { exitBlockers, FinishDialog } from "./ot-action-dialogs/finish-dialog"
export { ReceiptDialog } from "./ot-action-dialogs/receipt-dialog"
export { ReasonDialog } from "./ot-action-dialogs/reason-dialog"
export type { OtClassificationSnapshot } from "./ot-action-dialogs/reclassify-dialog"
export { ReclassifyDialog } from "./ot-action-dialogs/reclassify-dialog"
