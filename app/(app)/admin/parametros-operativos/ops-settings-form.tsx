"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { SubmitButton } from "@/components/ui/submit-button"
import { toast } from "@/lib/toast"
import { formatCLP } from "@/lib/utils"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { saveOperationalSettingsAction } from "./actions"
import { PDF_DOCUMENT_LIST, PDF_ENGINE_LABELS } from "@/lib/pdf/engines"
import type { PdfEngineSettings } from "@/lib/services/system-settings"
import { runFormAction } from "@/lib/hooks/use-form-action"

interface OpsSettingsFormProps {
  current: {
    exportMaxRows: number
    notificationRetentionDays: number
    feedbackAttachmentMaxMb: number
    pdtpEvidenceMaxMb: number
    pdtpEvidenceRetentionDays: number
    purchasingClpTolerance: number
    repuestosQuotationThresholdClp: number
    mantencionActionTypeRequired: number
    mantencionExcludeTestRows: number
    mantencionFindingWithoutOtDays: number
  }
  defaults: typeof import("@/lib/services/system-settings").DEFAULT_OPS_SETTINGS
  office: {
    worksites: { id: string; name: string; code: string }[]
    configuredId: string
    resolvedId: string | null
  }
  pdfEngines: PdfEngineSettings
}

export function OpsSettingsForm({ current, defaults, office, pdfEngines }: OpsSettingsFormProps) {
  const resuelta = office.worksites.find((w) => w.id === office.resolvedId)
  const [state, formAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await runFormAction(saveOperationalSettingsAction, prev, formData)
      if (result.ok) {
        toast.success(result.message ?? "Parámetros guardados")
      } else if (result.message) {
        toast.error(result.message)
      }
      return result
    },
    INITIAL_STATE,
  )
  return (
    <form action={formAction} className="space-y-6">
      {state.message && !state.ok && (
        <div className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger)]">
          {state.message}
        </div>
      )}

      <Section

      title="Bodega de origen"
        description="Qué faena representa la oficina central: de ahí sale el stock de toda guía de despacho interna y ahí se registra la llegada del proveedor."
      >
        <Field
        label="Faena que hace de oficina"
          htmlFor="officeWorksiteId"
          helper={
            office.configuredId
              ? "Fijada explícitamente: sobrevive a que renombren la faena."
              : `Hoy se deduce del nombre y da ${resuelta ? `“${resuelta.name}”` : "ninguna faena — por eso la recepción en oficina falla"}. Elígela para dejar de depender del nombre.`
          }
          error={state.fieldErrors?.officeWorksiteId?.[0]}
        >
          <OptionSelect
          id="officeWorksiteId"
            name="officeWorksiteId"
            defaultValue={office.configuredId}
            emptyLabel="Deducir por el nombre de la faena"
            options={office.worksites.map((worksite) => ({
              value: worksite.id,
              label: `${worksite.name} · ${worksite.code}`,
            }))}
            error={!!state.fieldErrors?.officeWorksiteId}
          />
        </Field>
      </Section>

      <Section
      title="Exportaciones"
        description="Tope de filas por archivo al exportar listados. Lo aplican la ruta de Reportes y los Excel de Stock y Kardex; la exportación de facturas emitidas conserva su propio tope de 5.000 filas porque pagina la consulta de a 200."
      >
        <Field
        label="Máximo de filas por exportación"
          htmlFor="exportMaxRows"
          helper={`Predeterminado: ${defaults.exportMaxRows}. Rango permitido: 100 a 100.000. Al superarlo, el archivo se corta y queda avisado en su hoja de metadatos.`}
          error={state.fieldErrors?.exportMaxRows?.[0]}
        >
          <Input
          id="exportMaxRows"
            name="exportMaxRows"
            type="number"
            min={100}
            max={100_000}
            step={100}
            defaultValue={String(current.exportMaxRows)}
            error={!!state.fieldErrors?.exportMaxRows}
          />
        </Field>
      </Section>

      <Section

      title="Conciliación de compras"
        description="Diferencia en pesos que se acepta entre el total de la OC y el de la factura antes de marcar discrepancia."
      >
        <Field
        label="Tolerancia de conciliación (CLP)"
          htmlFor="purchasingClpTolerance"
          helper={`Predeterminado: ${defaults.purchasingClpTolerance} (el peso de redondeo). Rango permitido: 0 a 100.000. No afecta el vínculo automático entre DTE y factura, que siempre exige calce exacto.`}
          error={state.fieldErrors?.purchasingClpTolerance?.[0]}
        >
          <Input
          id="purchasingClpTolerance"
            name="purchasingClpTolerance"
            type="number"
            min={0}
            max={100_000}
            step={1}
            defaultValue={String(current.purchasingClpTolerance)}
            error={!!state.fieldErrors?.purchasingClpTolerance}
          />
        </Field>
      </Section>

      <Section

      title="Repuestos"
        description="Cuándo una solicitud de repuestos puede enviarse sin las tres cotizaciones. Los servicios conservan la regla de siempre."
      >
        <Field
        label="Monto bajo el cual no se exigen cotizaciones (CLP)"
          htmlFor="repuestosQuotationThresholdClp"
          helper={`Predeterminado: ${formatCLP(defaults.repuestosQuotationThresholdClp)}. Bajo este monto una solicitud de repuestos puede enviarse con una cotización o sólo con precios estimados. 0 = siempre se exigen.`}
          error={state.fieldErrors?.repuestosQuotationThresholdClp?.[0]}
        >
          <Input
          id="repuestosQuotationThresholdClp"
            name="repuestosQuotationThresholdClp"
            type="number"
            min={0}
            max={50_000_000}
            step={1}
            defaultValue={String(current.repuestosQuotationThresholdClp)}
            error={!!state.fieldErrors?.repuestosQuotationThresholdClp}
          />
        </Field>
      </Section>

      <Section title="Mantención" description="Reglas de la orden de trabajo, del historial importado y del tablero de mantención.">
        <input type="hidden" name="mantencionActionTypeRequired__present" value="1" />
        <Checkbox
        id="mantencionActionTypeRequired"
          name="mantencionActionTypeRequired"
          defaultChecked={current.mantencionActionTypeRequired === 1}
          label="Exigir el tipo de acción (preventiva, correctiva o predictiva) al crear una OT"
        />
        <input type="hidden" name="mantencionExcludeTestRows__present" value="1" />
        <Checkbox
        id="mantencionExcludeTestRows"
          name="mantencionExcludeTestRows"
          defaultChecked={current.mantencionExcludeTestRows === 1}
          label="Al importar el historial, dejar fuera las filas marcadas como posible prueba (si no, se importan marcadas y el tablero no las cuenta)"
        />
        <Field
        label="Días para que un hallazgo «mal estado» sin OT cuente como pendiente"
          htmlFor="mantencionFindingWithoutOtDays"
          helper={`Predeterminado: ${defaults.mantencionFindingWithoutOtDays}. Rango permitido: 1 a 60 días.`}
          error={state.fieldErrors?.mantencionFindingWithoutOtDays?.[0]}
        >
          <Input
          id="mantencionFindingWithoutOtDays"
            name="mantencionFindingWithoutOtDays"
            type="number"
            min={1}
            max={60}
            step={1}
            defaultValue={String(current.mantencionFindingWithoutOtDays)}
            error={!!state.fieldErrors?.mantencionFindingWithoutOtDays}
          />
        </Field>
      </Section>

      <Section
      title="Notificaciones"
        description="Cuánto tiempo se conservan las notificaciones leídas antes de purga. La purga corre sola todos los días (job «notifications-retention»); las notificaciones sin leer nunca se borran por antigüedad."
      >
        <Field
        label="Retención (días)"
          htmlFor="notificationRetentionDays"
          helper={`Predeterminado: ${defaults.notificationRetentionDays}. Rango permitido: 7 a 3.650 días.`}
          error={state.fieldErrors?.notificationRetentionDays?.[0]}
        >
          <Input
          id="notificationRetentionDays"
            name="notificationRetentionDays"
            type="number"
            min={7}
            max={3650}
            step={1}
            defaultValue={String(current.notificationRetentionDays)}
            error={!!state.fieldErrors?.notificationRetentionDays}
          />
        </Field>
      </Section>

      <Section title="Adjuntos de soporte" description="Tamaño máximo que puede adjuntar un usuario al crear un ticket de soporte.">
        <Field
        label="Adjunto máximo (MB)"
          htmlFor="feedbackAttachmentMaxMb"
          helper={`Predeterminado: ${defaults.feedbackAttachmentMaxMb}. Rango permitido: 1 a 20 MB.`}
          error={state.fieldErrors?.feedbackAttachmentMaxMb?.[0]}
        >
          <Input
          id="feedbackAttachmentMaxMb"
            name="feedbackAttachmentMaxMb"
            type="number"
            min={1}
            max={20}
            step={1}
            defaultValue={String(current.feedbackAttachmentMaxMb)}
            error={!!state.fieldErrors?.feedbackAttachmentMaxMb}
          />
        </Field>
      </Section>

      <Section
      title="Evidencias PDTP"
        description="Tamaño máximo y retención de las fotos asociadas a las ejecuciones PDTP. La retención la revisa un job mensual: en modo de prueba sólo informa, y nunca borra evidencia vinculada a una ejecución, CAPA u ocurrencia, menos aún si el caso sigue abierto."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
          label="Foto máxima (MB)"
            htmlFor="pdtpEvidenceMaxMb"
            helper={`Predeterminado: ${defaults.pdtpEvidenceMaxMb}. Rango: 1 a 100 MB. La subida rechaza el archivo sobre este tamaño y el mensaje muestra este mismo valor.`}
            error={state.fieldErrors?.pdtpEvidenceMaxMb?.[0]}
          >
            <Input
            id="pdtpEvidenceMaxMb"
              name="pdtpEvidenceMaxMb"
              type="number"
              min={1}
              max={100}
              step={1}
              defaultValue={String(current.pdtpEvidenceMaxMb)}
              error={!!state.fieldErrors?.pdtpEvidenceMaxMb}
            />
          </Field>
          <Field
          label="Retención (días)"
            htmlFor="pdtpEvidenceRetentionDays"
            helper={`Predeterminado: ${defaults.pdtpEvidenceRetentionDays}. Rango: 30 a 3.650 días. El borrado real de archivos no vinculados exige además la variable de servidor PDTP_EVIDENCE_RETENTION_DELETE=true; sin ella, la corrida mensual queda en el informe.`}
            error={state.fieldErrors?.pdtpEvidenceRetentionDays?.[0]}
          >
            <Input
            id="pdtpEvidenceRetentionDays"
              name="pdtpEvidenceRetentionDays"
              type="number"
              min={30}
              max={3650}
              step={1}
              defaultValue={String(current.pdtpEvidenceRetentionDays)}
              error={!!state.fieldErrors?.pdtpEvidenceRetentionDays}
            />
          </Field>
        </div>
      </Section>

      <Section

      title="Motor de generación de PDF"
        description="Qué motor arma cada documento. Chromium abre la vista de impresión en un navegador sin interfaz; pdfcn compone el PDF directamente en el servidor."
      >
        <TableRoot framed={false}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Documento</TableHead>
                <TableHead scope="col">Motor</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {PDF_DOCUMENT_LIST.map((spec) => {
                const unico = spec.engines.length === 1
                return (
                  <TableRow key={spec.id}>
                    <TableCell>
                      <label htmlFor={`pdfEngine-${spec.id}`}>{spec.label}</label>
                    </TableCell>
                    <TableCell>
                      <OptionSelect
                      id={`pdfEngine-${spec.id}`}
                        name={`pdfEngine.${spec.id}`}
                        defaultValue={pdfEngines[spec.id]}
                        disabled={unico}
                        options={spec.engines.map((engine) => ({
                          value: engine,
                          label: PDF_ENGINE_LABELS[engine],
                        }))}
                        error={!!state.fieldErrors?.[`pdfEngine.${spec.id}`]}
                      />
                      {unico && (
                        <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                          Solo Chromium por ahora.
                        </p>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableRoot>
      </Section>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={() => window.location.reload()}>Restablecer</Button>
        <SubmitButton label="Guardar parámetros" loadingLabel="Guardando..." />
      </div>
    </form>
  )
}

function Section({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <h2 className="mb-1 text-sm font-semibold">{title}</h2>
      <p className="mb-4 text-xs text-[var(--color-text-muted)]">{description}</p>
      <FieldGroup className="gap-4">{children}</FieldGroup>
    </Card>
  )
}
