"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { bulkEntryIntact } from "../_hooks/use-inspection-draft"
import { bulkConformingTargets } from "./run-view-helpers"
import type { RunViewModel } from "./run-view-types"

export type BulkConformModel = Pick<RunViewModel, "sections" | "drafts" | "inspectionDraft" | "channel">

/**
 * «Todo conforme» de una sección (`sectionId`) o de la inspección entera: marca
 * «conforme» sólo lo que sigue sin responder, deja editar las excepciones y
 * ofrece Deshacer (que no pisa lo que se tocó después). El Deshacer sale donde
 * se pidió. Vive en la sección y en la cabecera, no en la barra fija del teléfono.
 */
export function BulkConformButtons({ model, sectionId, className }: { model: BulkConformModel; sectionId?: string; className?: string }) {
  const { sections, drafts, inspectionDraft, channel } = model
  const targets = React.useMemo(() => bulkConformingTargets(sections, drafts, sectionId), [sections, drafts, sectionId])
  const undo = inspectionDraft.bulkUndo
  // Deshacer cuenta sólo lo que sigue como se marcó: lo que la persona cambió después no se revierte.
  const restorable = undo === null ? 0 : undo.entries.filter((entry) => bulkEntryIntact(drafts[entry.key], entry.applied)).length
  const showUndo = undo !== null && undo.scope === (sectionId ?? null) && restorable > 0
  if (targets.length === 0 && !showUndo) return null
  return (
    <div className={className ?? "flex flex-wrap items-center gap-2"}>
      {targets.length > 0 && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={channel.locked}
          onClick={() => inspectionDraft.conformMany(targets, sectionId ?? null)}
        >
          {sectionId ? "Marcar la sección como conforme" : "Todo conforme"} ({targets.length})
        </Button>
      )}
      {showUndo && (
        <Button type="button" size="sm" variant="ghost" disabled={channel.locked} onClick={() => inspectionDraft.undoBulk()}>
          Deshacer ({restorable})
        </Button>
      )}
    </div>
  )
}
