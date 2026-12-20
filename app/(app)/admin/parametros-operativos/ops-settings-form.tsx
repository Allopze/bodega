"use client"

import { useEffect } from "react"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { toast } from "@/lib/toast"
import { countOf, formatCLP } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import { INITIAL_STATE } from "@/lib/form-state"
import { PDF_DOCUMENT_LIST, PDF_ENGINE_LABELS } from "@/lib/pdf/engines"
import type { PdfEngineSettings } from "@/lib/services/system-settings"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { formatInt, settingHelp } from "../parametros/number-field"
import { saveOperationalSettingsAction } from "./actions"
import { OPS_NUMBER_FIELDS, OPS_NUMBER_UNITS, type OpsNumberField } from "./ops-fields"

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
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(saveOperationalSettingsAction, {
    initialState: INITIAL_STATE,
    keep: Object.keys(OPS_NUMBER_FIELDS),
  })
  const kept = keptValues(state)

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])

  /** Ayuda de un campo numérico: predeterminado y rango siempre con separador de miles. */
  function help(field: OpsNumberField, defaultText: string, extra?: string) {
    return settingHelp({ defaultText, range: OPS_NUMBER_FIELDS[field], unit: OPS_NUMBER_UNITS[field], extra })
  }

  /** Campo numérico corto. `grouped` lo escribe como texto con separador de miles («10.000»). */
  function numberInput(field: OpsNumberField, value: number, grouped = false) {
    const range = OPS_NUMBER_FIELDS[field]
    return (
      <Input
        id={field}
        name={field}
        {...(grouped
          ? { inputMode: "numeric" as const, autoComplete: "off" }
          : { type: "number", min: range.min, max: range.max, step: 1, inputMode: "numeric" as const })}
        required
        defaultValue={kept(field) ?? (grouped ? formatInt(value) : String(value))}
        error={!!fieldError(field)}
        className={grouped ? "max-w-48" : "max-w-36"}
      />
    )
  }

  // Los documentos con un solo motor no tienen nada que elegir: van en una línea, no en un selector apagado.
  const choosable = PDF_DOCUMENT_LIST.filter((spec) => spec.engines.length > 1)
  const fixed = PDF_DOCUMENT_LIST.filter((spec) => spec.engines.length === 1)

  return (
    <form action={formAction} noValidate className="grid gap-4 xl:grid-cols-2 xl:items-start">
      {state.message && !state.ok && !state.fieldErrors && (
        <div role="alert" className="rounded-[var(--radius)] border border-[var(--color-danger)] bg-[var(--color-surface-2)] p-3 text-sm text-[var(--color-danger-ink)] xl:col-span-2">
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
              : `Hoy se deduce del nombre y da ${resuelta ? `“${resuelta.name}”` : "ninguna faena, por eso la recepción en oficina falla"}. Elígela para dejar de depender del nombre.`
          }
          error={fieldError("officeWorksiteId")}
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
            error={!!fieldError("officeWorksiteId")}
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
          required
          helper={help("exportMaxRows", formatInt(defaults.exportMaxRows), "Al superarlo, el archivo se corta y queda avisado en su hoja de metadatos.")}
          error={fieldError("exportMaxRows")}
        >
          {numberInput("exportMaxRows", current.exportMaxRows, true)}
        </Field>
      </Section>

      <Section
        title="Conciliación de compras"
        description="Diferencia en pesos que se acepta entre el total de la OC y el de la factura antes de marcar discrepancia."
      >
        <Field
          label="Tolerancia de conciliación (CLP)"
          htmlFor="purchasingClpTolerance"
          required
          helper={help("purchasingClpTolerance", `${formatCLP(defaults.purchasingClpTolerance)} (el peso de redondeo)`, "No afecta el vínculo automático entre DTE y factura, que siempre exige calce exacto.")}
          error={fieldError("purchasingClpTolerance")}
        >
          {numberInput("purchasingClpTolerance", current.purchasingClpTolerance, true)}
        </Field>
      </Section>

      <Section
        title="Repuestos"
        description="Cuándo una solicitud de repuestos puede enviarse sin las tres cotizaciones. Los servicios conservan la regla de siempre."
      >
        <Field
          label="Monto bajo el cual no se exigen cotizaciones (CLP)"
          htmlFor="repuestosQuotationThresholdClp"
          required
          helper={help("repuestosQuotationThresholdClp", formatCLP(defaults.repuestosQuotationThresholdClp), "Bajo este monto una solicitud de repuestos puede enviarse con una cotización o sólo con precios estimados. 0 = siempre se exigen.")}
          error={fieldError("repuestosQuotationThresholdClp")}
        >
          {numberInput("repuestosQuotationThresholdClp", current.repuestosQuotationThresholdClp, true)}
        </Field>
      </Section>

      <Section title="Mantención" description="Reglas de la orden de trabajo, del historial importado y del tablero de mantención.">
        <div>
          <input type="hidden" name="mantencionActionTypeRequired__present" value="1" />
          <Checkbox
            id="mantencionActionTypeRequired"
            name="mantencionActionTypeRequired"
            defaultChecked={current.mantencionActionTypeRequired === 1}
            label="Exigir el tipo de acción al crear una OT"
          />
          <p className="ml-6 text-xs text-[var(--color-text-muted)]">Preventiva, correctiva o predictiva.</p>
        </div>
        <div>
          <input type="hidden" name="mantencionExcludeTestRows__present" value="1" />
          <Checkbox
            id="mantencionExcludeTestRows"
            name="mantencionExcludeTestRows"
            defaultChecked={current.mantencionExcludeTestRows === 1}
            label="Dejar fuera las posibles pruebas al importar el historial"
          />
          <p className="ml-6 text-xs text-[var(--color-text-muted)]">
            Si no, se importan marcadas como prueba y el tablero no las cuenta.
          </p>
        </div>
        <Field
          label="Días para contar un hallazgo sin OT como pendiente"
          htmlFor="mantencionFindingWithoutOtDays"
          required
          helper={help("mantencionFindingWithoutOtDays", countOf(defaults.mantencionFindingWithoutOtDays, "día"), "Rige para los hallazgos en «mal estado» que no tienen OT ni ingreso a taller.")}
          error={fieldError("mantencionFindingWithoutOtDays")}
        >
          {numberInput("mantencionFindingWithoutOtDays", current.mantencionFindingWithoutOtDays)}
        </Field>
      </Section>

      <Section
        title="Notificaciones"
        description="Cuánto tiempo se conservan las notificaciones leídas antes de purga. La purga corre sola todos los días; las notificaciones sin leer nunca se borran por antigüedad."
      >
        <Field
          label="Retención (días)"
          htmlFor="notificationRetentionDays"
          required
          helper={help("notificationRetentionDays", countOf(defaults.notificationRetentionDays, "día"))}
          error={fieldError("notificationRetentionDays")}
        >
          {numberInput("notificationRetentionDays", current.notificationRetentionDays)}
        </Field>
      </Section>

      <Section title="Adjuntos de soporte" description="Tamaño máximo que puede adjuntar un usuario al crear un ticket de soporte.">
        <Field
          label="Adjunto máximo (MB)"
          htmlFor="feedbackAttachmentMaxMb"
          required
          helper={help("feedbackAttachmentMaxMb", `${defaults.feedbackAttachmentMaxMb} MB`)}
          error={fieldError("feedbackAttachmentMaxMb")}
        >
          {numberInput("feedbackAttachmentMaxMb", current.feedbackAttachmentMaxMb)}
        </Field>
      </Section>

      <Section
        title="Evidencias PDTP"
        description="Tamaño máximo y retención de las fotos asociadas a las ejecuciones PDTP. La retención la revisa un proceso mensual, y nunca borra evidencia vinculada a una ejecución, CAPA u ocurrencia, menos aún si el caso sigue abierto."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Foto máxima (MB)"
            htmlFor="pdtpEvidenceMaxMb"
            required
            helper={help("pdtpEvidenceMaxMb", `${defaults.pdtpEvidenceMaxMb} MB`, "La subida rechaza el archivo sobre este tamaño y el mensaje muestra este mismo valor.")}
            error={fieldError("pdtpEvidenceMaxMb")}
          >
            {numberInput("pdtpEvidenceMaxMb", current.pdtpEvidenceMaxMb)}
          </Field>
          <Field
            label="Retención (días)"
            htmlFor="pdtpEvidenceRetentionDays"
            required
            helper={help("pdtpEvidenceRetentionDays", countOf(defaults.pdtpEvidenceRetentionDays, "día"), "El borrado real de archivos no vinculados debe estar activado además en el servidor (pídeselo a TI); mientras no lo esté, la corrida mensual sólo deja un informe.")}
            error={fieldError("pdtpEvidenceRetentionDays")}
          >
            {numberInput("pdtpEvidenceRetentionDays", current.pdtpEvidenceRetentionDays)}
          </Field>
        </div>
      </Section>

      <Section
        title="Motor de generación de PDF"
        description="Qué motor arma cada documento. Chromium abre la vista de impresión en un navegador sin interfaz; pdfcn compone el PDF directamente en el servidor."
      >
        {choosable.map((spec) => (
          <Field key={spec.id} label={spec.label} htmlFor={`pdfEngine-${spec.id}`} error={fieldError(`pdfEngine.${spec.id}`)}>
            <OptionSelect
              id={`pdfEngine-${spec.id}`}
              name={`pdfEngine.${spec.id}`}
              defaultValue={pdfEngines[spec.id]}
              options={spec.engines.map((engine) => ({
                value: engine,
                label: PDF_ENGINE_LABELS[engine],
              }))}
              error={!!fieldError(`pdfEngine.${spec.id}`)}
            />
          </Field>
        ))}
        {fixed.length > 0 && (
          <p className="text-xs text-[var(--color-text-muted)]">
            {fixed.map((spec) => spec.label).join(", ")}: sólo se generan con Chromium por ahora.
          </p>
        )}
      </Section>

      <SettingsFormFooter done={justSucceeded} className="xl:col-span-2" />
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
