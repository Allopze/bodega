"use client"

import * as React from "react"
import { SecretSettingField } from "@/components/admin/secret-setting-field"
import { IntegrationSettingsDialog } from "@/components/admin/integration-settings-dialog"
import { Callout } from "@/components/ui/callout"
import { Combobox } from "@/components/ui/combobox"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { Switch } from "@/components/ui/switch"
import {
  ANTHROPIC_READER_MODELS,
  COMMANDCODE_READER_MODELS,
  DEFAULT_READER_EFFORT,
  DEFAULT_READER_MODEL,
  PAPER_READER_EFFORT_LABEL,
  PAPER_READER_PROVIDER_LABEL,
  PAPER_READER_PROVIDERS,
  readerEffortsFor,
  type PaperReaderEffort,
  type PaperReaderModelOption,
  type PaperReaderProvider,
} from "@/lib/services/inspection-forms/paper-reader-options"
import type { PaperReaderAdminStatus } from "@/lib/services/inspection-forms/paper-reader-settings"
import { clearPaperReaderSettingsAction, savePaperReaderSettingsAction, testPaperReaderAction } from "./actions"

export interface ReaderSettingsView {
  status: PaperReaderAdminStatus
  provider: PaperReaderProvider
  enabled: boolean
  model: string
  effort: string
  /** Registrar solas las páginas limpias (rige sólo con Claude). */
  autoRegister: boolean
  /** URL del lector local según el `.env`; `null` si el servidor no tiene. */
  localUrl: string | null
  /** Catálogo vivo de Command Code (con la llave guardada); `null` si no se pudo leer. */
  commandCodeModels: PaperReaderModelOption[] | null
}

const PROVIDER_HINT: Record<PaperReaderProvider, string> = {
  local: "Qwen3-VL-2B en el servidor. Corre en segundo plano y nada sale de la plataforma.",
  anthropic: "Claude por la API de Anthropic, con la llave de la cuenta de la empresa.",
  commandcode: "Los modelos de la cuenta de Command Code (Claude, GPT, Gemini, Qwen…).",
}

/**
 * La ayuda del razonamiento. Con Claude, el recomendado es «Alto»: si el valor elegido es otro, la ayuda lo
 * dice, para que quien ve «Alto es el recomendado» sobre un «Medio» no crea que ya está en el recomendado.
 */
function effortHelp(provider: PaperReaderProvider, effort: string): string {
  if (provider !== "anthropic") return "Más razonamiento puede leer mejor la letra difícil, pero tarda y cuesta más."
  const recommended = DEFAULT_READER_EFFORT.anthropic
  const base = `${PAPER_READER_EFFORT_LABEL[recommended]} es el recomendado: con Claude Opus 5.5 leyó mejor los papeles reales que medio, casi al mismo costo. Muy alto y máximo tardan y cuestan más sin leer mejor.`
  return effort === recommended ? base : `${base} Ahora está en «${PAPER_READER_EFFORT_LABEL[effort as PaperReaderEffort] ?? effort}».`
}

/**
 * «Configurar» de Administración › Lector de letra: quién lee lo manuscrito de los
 * Reportes de turno (encabezado, operador, área, control de mantención y
 * observaciones), con qué modelo y cuánto razona. Vivía en Reportes de turno y se
 * movió a Administración el 2026-12-18 (pedido del usuario): es configuración del
 * sistema, `admin:config`, que las acciones vuelven a exigir. Las llaves no vuelven
 * al navegador: el campo parte vacío y vacío conserva la guardada.
 */
export function ReaderSettingsDialog({ settings }: { settings: ReaderSettingsView }) {
  const { status } = settings
  const [provider, setProvider] = React.useState<PaperReaderProvider>(settings.provider)
  const [models, setModels] = React.useState<Record<"anthropic" | "commandcode", string>>({
    anthropic: settings.provider === "anthropic" ? settings.model : DEFAULT_READER_MODEL.anthropic,
    commandcode: settings.provider === "commandcode" ? settings.model : DEFAULT_READER_MODEL.commandcode,
  })
  const [effort, setEffort] = React.useState(settings.effort)
  const [autoRegister, setAutoRegister] = React.useState(settings.autoRegister)

  const commandCodeOptions = React.useMemo(() => {
    const live = settings.commandCodeModels ?? []
    const known = new Map(COMMANDCODE_READER_MODELS.map((model) => [model.id, model]))
    // Los de imagen conocidos primero; luego el resto del catálogo vivo.
    const rest = live.filter((model) => !known.has(model.id))
    return [...COMMANDCODE_READER_MODELS, ...rest].map((model) => ({ value: model.id, label: model.label, hint: model.id }))
  }, [settings.commandCodeModels])

  const external = provider !== "local"
  // Las llaves se ven apagadas sin llavero: el motivo va junto al campo, no sólo en el aviso de arriba.
  const keyringReason = !status.canStoreSecrets && (
    <p className="-mt-2 text-xs text-[var(--color-text-muted)]">
      No se puede guardar: este servidor no tiene llavero de cifrado.
    </p>
  )
  const externalNote = external && (
    <Callout tone="info">
      Con un proveedor externo salen de la plataforma sólo los recortes de lo manuscrito (el encabezado, el operador y
      el área, el control de mantención y las observaciones, con el nombre del operador), nunca la página completa ni las
      firmas. Cada página se cobra a la cuenta del proveedor: son dos consultas por página. Las reglas que validan lo
      leído se midieron con el modelo local: con otro modelo conviene revisar las primeras propuestas con la foto.
    </Callout>
  )

  return (
    <IntegrationSettingsDialog
      idPrefix="lector"
      triggerVariant="primary"
      providerName="el lector de letra"
      description="Quién lee lo escrito a mano en cada reporte (encabezado, operador, área, control de mantención y observaciones) para proponerlo en la revisión."
      canStoreSecrets={status.canStoreSecrets}
      withoutKeyringNote="El proveedor, el modelo y el interruptor sí se pueden guardar; las llaves de Anthropic y Command Code no."
      hasStoredSettings={status.hasStoredSettings}
      syncEnabled={settings.enabled}
      syncLabel="Lectura automática"
      syncDescription="Lee cada página al subirla, en segundo plano. Apagada, lo manuscrito se teclea mirando la foto."
      saveAction={savePaperReaderSettingsAction}
      clearAction={clearPaperReaderSettingsAction}
      testAction={testPaperReaderAction}
    >
      <Field label="Quién lee" htmlFor="lector-provider" helper={PROVIDER_HINT[provider]}>
        <OptionSelect
          id="lector-provider"
          name="provider"
          value={provider}
          onValueChange={(value) => {
            const next = value as PaperReaderProvider
            setProvider(next)
            // Con Anthropic no hay «El del modelo»: parte en el recomendado (alto).
            if (next === "anthropic" && effort === "") setEffort(DEFAULT_READER_EFFORT.anthropic)
          }}
          options={PAPER_READER_PROVIDERS.map((value) => ({ value, label: PAPER_READER_PROVIDER_LABEL[value] }))}
        />
      </Field>

      {provider === "local" && (
        <p className="text-xs text-[var(--color-text-muted)]">
          {settings.localUrl
            ? <>Servidor local: <span className="font-mono">{settings.localUrl}</span>. El modelo lo fijan los archivos que monta el servicio.</>
            : "Este servidor no tiene un lector local configurado: con esta opción las páginas se teclean."}
        </p>
      )}

      {provider === "anthropic" && (
        <>
          <Field label="Modelo" htmlFor="lector-model-anthropic" helper={ANTHROPIC_READER_MODELS.find((model) => model.id === models.anthropic)?.hint}>
            <OptionSelect
              id="lector-model-anthropic"
              name="model"
              value={models.anthropic}
              onValueChange={(value) => setModels((current) => ({ ...current, anthropic: value }))}
              options={ANTHROPIC_READER_MODELS.map((model) => ({ value: model.id, label: model.label }))}
            />
          </Field>
          <SecretSettingField
            id="lector-anthropic-key"
            name="anthropicApiKey"
            label="Llave de la API de Anthropic"
            type="password"
            status={status.fields.anthropicApiKey}
            clearName="clearAnthropicApiKey"
            disabled={!status.canStoreSecrets}
            placeholder="sk-ant-…"
          />
          {keyringReason}
        </>
      )}

      {provider === "commandcode" && (
        <>
          <Field
            label="Modelo"
            htmlFor="lector-model-commandcode"
            helper={settings.commandCodeModels
              ? "Primero los que leen imágenes; puedes buscar cualquiera del catálogo de la cuenta."
              : "Modelos con imágenes. Con la llave guardada aparece el catálogo completo de la cuenta."}
          >
            <Combobox
              id="lector-model-commandcode"
              options={commandCodeOptions}
              value={models.commandcode}
              onChange={(value) => setModels((current) => ({ ...current, commandcode: value }))}
              placeholder="Buscar modelo…"
              allowCustomValue
              maxVisible={200}
            />
          </Field>
          <input type="hidden" name="model" value={models.commandcode} />
          <SecretSettingField
            id="lector-commandcode-key"
            name="commandcodeApiKey"
            label="Llave de Command Code"
            type="password"
            status={status.fields.commandcodeApiKey}
            clearName="clearCommandcodeApiKey"
            disabled={!status.canStoreSecrets}
          />
          {keyringReason}
        </>
      )}

      {external && (
        <Field
          label="Razonamiento"
          htmlFor="lector-effort"
          helper={effortHelp(provider, effort)}
        >
          <OptionSelect
            id="lector-effort"
            name="effort"
            value={effort}
            onValueChange={setEffort}
            emptyLabel={provider === "anthropic" ? undefined : PAPER_READER_EFFORT_LABEL[""]}
            options={readerEffortsFor(provider).filter(Boolean).map((value) => ({ value, label: PAPER_READER_EFFORT_LABEL[value] }))}
          />
        </Field>
      )}
      {!external && <input type="hidden" name="effort" value={effort} />}

      {/* Va siempre en el envío: guardar con otro lector no debe apagarlo sin que nadie lo toque. */}
      <input type="hidden" name="autoRegister" value={autoRegister ? "on" : ""} />
      {provider === "anthropic" && (
        <div className="flex items-center justify-between gap-4 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2.5">
          <div>
            <p className="text-sm font-medium text-[var(--color-text)]">Registrar solas las páginas limpias</p>
            <p className="text-xs text-[var(--color-text-muted)]">
              Una página sin fallas, sin dudas y con todo lo que exige la plantilla se registra sola, a nombre de quien la
              subió. Las que tienen fallas, datos que no cuadran o un operador nuevo quedan para revisar, con el motivo.
            </p>
          </div>
          <Switch
            checked={autoRegister}
            onCheckedChange={setAutoRegister}
            label="Registrar solas las páginas limpias"
            id="lector-auto-register"
          />
        </div>
      )}

      {externalNote}
    </IntegrationSettingsDialog>
  )
}
