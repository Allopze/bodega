"use client"

import * as React from "react"
import { Plus, UploadSimple } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { ResponsibleForm } from "./responsible-form"
import { SheetForm, type ProgramOption } from "./sheet-form"
import { ActivityForm } from "./activity-form"
import type { PdtpTab } from "./catalog-tabs"
import type { RoleLabels } from "./role-labels"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PdtpActivityCreator, type CreatorCapabilityOption, type CreatorConnectorOption, type PdtpActivityCreatorProgramOption } from "@/components/prevention/pdtp-activity-creator"
import type { PdtpActivityPickerOption } from "@/components/prevention/pdtp-activity-picker"

/**
 * Acciones de página de Catálogos PDTP. El botón de alta sigue a la pestaña
 * abierta («Nueva actividad» en Actividades, «Nuevo responsable» en
 * Responsables, «Nueva hoja» en Hojas): antes había un único «Nuevo» que
 * preguntaba qué crear sin saber en qué pestaña estaba la persona. La pestaña
 * Programas es de solo lectura y no tiene alta.
 *
 * Los formularios quedan montados siempre: cada uno conserva su estado aunque
 * la persona cambie de pestaña con uno abierto.
 */
export function PdtpActions({
  tab,
  programs,
  roleOptions,
  roleLabels,
  responsibleCatalog,
  catalogActivities,
  canManagePrograms,
  connectors,
  capabilities,
}: {
  tab: PdtpTab
  programs: ProgramOption[]
  roleOptions: string[]
  roleLabels?: RoleLabels
  responsibleCatalog: Array<{ slug: string; displayName: string }>
  catalogActivities: Array<PdtpActivityPickerOption & { executionGuidance: string; currentRevision: number }>
  canManagePrograms: boolean
  /**
   * Submódulos destino con lo que cada uno permite acreditar. Sin ellos el
   * formulario usa el registro de conectores. El alta desde Administración no
   * lleva faenas cargadas, así que ofrece «Vincular más adelante» y no elige
   * instrumento: el vínculo se hace en el programa.
   */
  connectors?: CreatorConnectorOption[]
  capabilities?: CreatorCapabilityOption[]
}) {
  const [respSheetOpen, setRespSheetOpen] = React.useState(false)
  const [sheetSheetOpen, setSheetSheetOpen] = React.useState(false)
  const [activitySheetOpen, setActivitySheetOpen] = React.useState(false)
  const [publishDialogOpen, setPublishDialogOpen] = React.useState(false)
  // Un borrador ya enviado a revisión tiene su contenido bloqueado: no recibe actividades.
  const draftPrograms = programs.filter((program) => program.status === "draft" && program.editable !== false)
  // «Publicar y agregar» exige `prevention:pdtp:program:manage` y un programa en borrador.
  const canPublishAndAdd = canManagePrograms && draftPrograms.length > 0

  return (
    <>
      {tab === "activities" && (
        <>
          <Button size="sm" variant="primary" onClick={() => setActivitySheetOpen(true)}>
            <Plus size={14} />Nueva actividad
          </Button>
          {canPublishAndAdd && (
            <Button size="sm" variant="secondary" aria-haspopup="dialog" onClick={() => setPublishDialogOpen(true)}>
              <UploadSimple size={14} />Publicar y agregar actividad
            </Button>
          )}
        </>
      )}
      {tab === "responsibles" && (
        <Button size="sm" variant="primary" onClick={() => setRespSheetOpen(true)}>
          <Plus size={14} />Nuevo responsable
        </Button>
      )}
      {tab === "sheets" && (
        <Button size="sm" variant="primary" onClick={() => setSheetSheetOpen(true)}>
          <Plus size={14} />Nueva hoja
        </Button>
      )}

      <ResponsibleForm
        key="nuevo-responsable"
        open={respSheetOpen}
        onClose={() => setRespSheetOpen(false)}
        editResponsible={null}
        roleOptions={roleOptions}
        roleLabels={roleLabels}
      />

      <Dialog open={publishDialogOpen} onOpenChange={(open) => { if (!open) setPublishDialogOpen(false) }}>
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Publicar y agregar actividad</DialogTitle>
            <DialogDescription>Crea la actividad en el catálogo, la publica y la agrega a un programa en borrador, en una sola operación.</DialogDescription>
          </DialogHeader>
          <PdtpActivityCreator
            mode="admin_create_and_add"
            programs={draftPrograms.map((program) => ({
              id: program.id,
              title: program.title,
              year: program.year,
              version: program.version,
            })) as PdtpActivityCreatorProgramOption[]}
            responsibleCatalog={responsibleCatalog}
            catalogActivities={catalogActivities}
            connectors={connectors}
            capabilities={capabilities}
            canCreateCatalogActivity
            // El diálogo ya titula y explica.
            hideHeader
            onSaved={() => setPublishDialogOpen(false)}
            onCancel={() => setPublishDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>

      <ActivityForm
        key="nueva-actividad"
        open={activitySheetOpen}
        onClose={() => setActivitySheetOpen(false)}
        activity={null}
      />

      <SheetForm
        key="nueva-hoja"
        open={sheetSheetOpen}
        onClose={() => setSheetSheetOpen(false)}
        editSheet={null}
        programs={programs}
        roleOptions={roleOptions}
        roleLabels={roleLabels}
      />
    </>
  )
}
