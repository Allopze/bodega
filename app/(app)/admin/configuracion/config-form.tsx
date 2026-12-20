"use client"

import { useEffect } from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"
import { Card } from "@/components/ui/card"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { SettingsFormFooter } from "@/components/admin/settings-form-footer"
import { INITIAL_STATE } from "@/lib/form-state"
import { keptValues } from "@/lib/validation/action-values"
import { updateSystemSettings } from "./actions"
import type { CompanyProfile } from "@/lib/services/system-settings"

interface ConfigFormProps {
  initialPdfMaxSizeMb:   number
  initialCompanyProfile: CompanyProfile
}

const TEXT_FIELDS = [
  "companyName", "companyRut", "companyAdherentNumber", "companyAddress", "companyBusinessActivity",
  "companyBranchAddress", "companyPhone", "companyEmail", "companyWebsite", "pdfMaxSizeMb",
] as const

export function ConfigForm({ initialPdfMaxSizeMb, initialCompanyProfile }: ConfigFormProps) {
  const [state, formAction, , fieldError, justSucceeded] = useFormAction(updateSystemSettings, {
    initialState: INITIAL_STATE,
    keep: TEXT_FIELDS,
  })
  const kept = keptValues(state)

  // Sólo el error va a toast: el éxito lo dice el check del botón, porque la persona se queda en la página.
  useEffect(() => {
    if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message)
  }, [state])

  return (
    // Dos columnas desde `xl`: los datos de la empresa a la izquierda; a la derecha cómo se ven en la OC,
    // la mutualidad y el límite de archivos. «Guardar» va en el pie de todo el formulario, igual que en las
    // demás pantallas de ajustes (antes quedaba bajo la columna derecha y parecía guardar sólo lo de ahí).
    <form action={formAction} noValidate className="grid gap-4 xl:grid-cols-2 xl:items-start">
      <Card className="min-w-0 p-5">
        <div className="mb-4">
          <h2 className="text-sm font-semibold text-[var(--color-text)]">
            Datos de empresa para órdenes de compra
          </h2>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            Estos datos aparecen en la versión imprimible que se envía al proveedor. Los campos sin asterisco son opcionales.
          </p>
        </div>

        {state.message && !state.ok && !state.fieldErrors && (
          <p role="alert" className="mb-4 text-sm text-[var(--color-danger-ink)]">{state.message}</p>
        )}

        <FieldGroup className="gap-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[1.4fr_0.8fr]">
            <Field
              label="Razón social o nombre"
              htmlFor="company-name"
              required
              helper="Se imprimirá en el encabezado de la orden de compra."
              error={fieldError("companyName")}
            >
              <Input
                id="company-name"
                name="companyName"
                required
                defaultValue={kept("companyName") ?? initialCompanyProfile.name}
                error={!!fieldError("companyName")}
              />
            </Field>
            <Field
              label="RUT"
              htmlFor="company-rut"
              error={fieldError("companyRut")}
            >
              <Input
                id="company-rut"
                name="companyRut"
                defaultValue={kept("companyRut") ?? initialCompanyProfile.rut}
                placeholder="76123456-7"
                error={!!fieldError("companyRut")}
                className="font-mono"
              />
            </Field>
          </div>

          <Field
            label="Dirección"
            htmlFor="company-address"
            helper="Casa matriz, oficina o dirección comercial."
            error={fieldError("companyAddress")}
          >
            <Textarea
              id="company-address"
              name="companyAddress"
              rows={2}
              maxLength={180}
              defaultValue={kept("companyAddress") ?? initialCompanyProfile.address}
              placeholder="Av. Principal 1234, Santiago"
              error={!!fieldError("companyAddress")}
              className="min-h-0"
            />
          </Field>

          <Field
            label="Giro"
            htmlFor="company-business-activity"
            helper="Se imprimirá como giro de Chome en la orden de compra."
            error={fieldError("companyBusinessActivity")}
          >
            <Input
              id="company-business-activity"
              name="companyBusinessActivity"
              defaultValue={kept("companyBusinessActivity") ?? initialCompanyProfile.businessActivity}
              placeholder="Servicios industriales"
              error={!!fieldError("companyBusinessActivity")}
            />
          </Field>

          <Field
            label="Otra dirección o sucursal"
            htmlFor="company-branch-address"
            helper="Aparece bajo el bloque de sucursales de la OC."
            error={fieldError("companyBranchAddress")}
          >
            <Textarea
              id="company-branch-address"
              name="companyBranchAddress"
              rows={2}
              maxLength={180}
              defaultValue={kept("companyBranchAddress") ?? initialCompanyProfile.branchAddress}
              placeholder="Pedro Aguirre Cerda 1156 Block 4to, Concepción"
              error={!!fieldError("companyBranchAddress")}
              className="min-h-0"
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Field
              label="Teléfono"
              htmlFor="company-phone"
              error={fieldError("companyPhone")}
            >
              <Input
                id="company-phone"
                name="companyPhone"
                defaultValue={kept("companyPhone") ?? initialCompanyProfile.phone}
                placeholder="+56 9 8765 4321"
                error={!!fieldError("companyPhone")}
              />
            </Field>
            <Field
              label="Correo"
              htmlFor="company-email"
              error={fieldError("companyEmail")}
            >
              <Input
                id="company-email"
                name="companyEmail"
                type="email"
                defaultValue={kept("companyEmail") ?? initialCompanyProfile.email}
                placeholder="compras@chome.cl"
                error={!!fieldError("companyEmail")}
              />
            </Field>
            <Field
              label="Sitio web"
              htmlFor="company-website"
              error={fieldError("companyWebsite")}
            >
              <Input
                id="company-website"
                name="companyWebsite"
                defaultValue={kept("companyWebsite") ?? initialCompanyProfile.website}
                placeholder="www.chome.cl"
                error={!!fieldError("companyWebsite")}
              />
            </Field>
          </div>
        </FieldGroup>
      </Card>

      <div className="min-w-0 space-y-4 xl:sticky xl:top-6">
        <OcHeaderPreview profile={initialCompanyProfile} />

        <Card className="p-5">
          <h2 className="mb-1 text-sm font-semibold text-[var(--color-text)]">Mutualidad</h2>
          <p className="mb-4 text-xs text-[var(--color-text-muted)]">
            Dato de Prevención: no sale en las órdenes de compra.
          </p>
          <Field
            label="N° de adherente"
            htmlFor="company-adherent-number"
            helper="Encabezado del RE-04 de la MIPER."
            error={fieldError("companyAdherentNumber")}
          >
            <Input
              id="company-adherent-number"
              name="companyAdherentNumber"
              defaultValue={kept("companyAdherentNumber") ?? initialCompanyProfile.adherentNumber}
              placeholder="252086"
              error={!!fieldError("companyAdherentNumber")}
              className="max-w-48"
            />
          </Field>
        </Card>

        <Card className="p-5">
          <h2 className="mb-4 text-sm font-semibold text-[var(--color-text)]">
            Parámetros de carga
          </h2>

          <FieldGroup className="gap-6">
            <Field
              label="Límite de archivo PDF (MB)"
              htmlFor="pdf-max-size"
              required
              helper="Tamaño máximo para facturas anexas en PDF."
              error={fieldError("pdfMaxSizeMb")}
            >
              <Input
                id="pdf-max-size"
                name="pdfMaxSizeMb"
                type="number"
                min="1"
                max="500"
                required
                defaultValue={kept("pdfMaxSizeMb") ?? initialPdfMaxSizeMb}
                error={!!fieldError("pdfMaxSizeMb")}
                className="max-w-36"
              />
            </Field>
          </FieldGroup>
        </Card>
      </div>

      <SettingsFormFooter done={justSucceeded} className="xl:col-span-2" />
    </form>
  )
}

function OcHeaderPreview({ profile }: { profile: CompanyProfile }) {
  return (
    <Card as="section" className="p-5">
      <div className="mb-3">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Vista en OC</h2>
        <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
          Encabezado que verá el proveedor.
        </p>
      </div>

      <div className="rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-tight text-[var(--color-text)]">
              {profile.name || "Chome"}
            </p>
            <div className="mt-2 space-y-1 text-xs text-[var(--color-text-muted)]">
              <PreviewLine label="Giro" value={profile.businessActivity} />
              <PreviewLine label="Casa matriz" value={profile.address} />
              <PreviewLine label="Fono" value={profile.phone} />
              {profile.branchAddress && (
                <>
                  <p className="pt-1 text-[var(--color-text-subtle)]">Otras direcciones o sucursales:</p>
                  <p>{profile.branchAddress}</p>
                </>
              )}
            </div>
          </div>

          <div className="shrink-0 rounded-[var(--radius-sm)] border border-[var(--color-primary-line)] px-2 py-1 text-right text-2xs font-semibold text-[var(--color-primary-ink)]">
            <p>R.U.T.: {profile.rut || "—"}</p>
            <p>Orden de compra</p>
            <p className="mt-1 font-mono text-xs">Nº 0001</p>
          </div>
        </div>
      </div>
    </Card>
  )
}

function PreviewLine({ label, value }: { label: string; value: string }) {
  if (!value.trim()) return null
  return (
    <p>
      <span className="text-[var(--color-text-subtle)]">{label}: </span>
      {value}
    </p>
  )
}
