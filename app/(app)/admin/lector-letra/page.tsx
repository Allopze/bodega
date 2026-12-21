import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { Card } from "@/components/ui/card"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { listCommandCodeModels } from "@/lib/services/inspection-forms/paper-reader-client"
import {
  ANTHROPIC_READER_MODELS,
  COMMANDCODE_READER_MODELS,
  PAPER_READER_EFFORT_LABEL,
  PAPER_READER_PROVIDER_LABEL,
} from "@/lib/services/inspection-forms/paper-reader-options"
import {
  loadCommandCodeApiKey,
  loadPaperReaderSettings,
  localReaderUrl,
  readPaperReaderAdminStatus,
} from "@/lib/services/inspection-forms/paper-reader-settings"
import type { SettingSource } from "@/lib/services/encrypted-settings"
import { ReaderSettingsDialog, type ReaderSettingsView } from "./reader-settings-dialog"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Lector de letra" }

const BREADCRUMBS = (
  <Breadcrumbs items={[
    { label: "Inicio", href: "/dashboard" },
    { label: "Administración", href: "/admin" },
    { label: "Lector de letra" },
  ]} />
)

/**
 * De dónde sale lo que se ve: lo guardado en la plataforma manda sobre el `.env` campo por campo,
 * así que puede venir de los dos lados. Los rótulos son los de `SETTING_SOURCE_LABELS`, que vive en
 * un componente de cliente y no se importa en el servidor.
 */
function originText(sources: SettingSource[]): string {
  const stored = sources.includes("system_settings")
  const server = sources.includes("environment")
  if (stored && server) return "Parte guardada en la plataforma y parte del servidor"
  if (stored) return "Guardado en la plataforma"
  if (server) return "Del servidor"
  return "Valores por defecto del servidor"
}

/** Los campos que se muestran (las llaves no: nunca se dice nada de su valor). */
const SHOWN_FIELDS = ["provider", "enabled", "model", "effort", "autoRegister"] as const

/**
 * Administración › Lector de letra (2026-12-18): quién lee lo escrito a mano en los «Reporte de
 * Equipos» que se suben en Mantención › Reportes de turno. Antes era un botón de esa cola; es
 * configuración del sistema (proveedor, modelo, llaves de pago), así que vive con las demás
 * integraciones y exige `admin:config`, igual que las acciones que guardan.
 */
export default async function LectorLetraPage() {
  let session
  try { session = await requirePermission("admin:config") }
  catch { redirect("/forbidden") }

  const { view: settings, ready } = await loadReaderSettingsView()
  const { status } = settings
  const external = settings.provider !== "local"
  const modelLabel = settings.provider === "local"
    ? "El que monta el servicio local"
    : [...ANTHROPIC_READER_MODELS, ...COMMANDCODE_READER_MODELS].find((model) => model.id === settings.model)?.label ?? settings.model
  // Encendida pero sin un lector que pueda atender: la misma regla con la que avisa «Guardar».
  const unusable = settings.enabled && !ready

  const rows: { term: string; value: string; note?: string }[] = [
    {
      term: "Lectura automática",
      value: settings.enabled ? "Encendida" : "Apagada",
      note: settings.enabled ? undefined : "Lo manuscrito se teclea mirando la foto.",
    },
    {
      term: "Quién lee",
      value: PAPER_READER_PROVIDER_LABEL[settings.provider],
      note: !unusable ? undefined
        : external ? "Falta la llave: mientras no esté, las páginas se teclean."
        : "Este servidor no tiene un lector local configurado: las páginas se teclean.",
    },
    { term: "Modelo", value: modelLabel },
    ...(external ? [{ term: "Razonamiento", value: PAPER_READER_EFFORT_LABEL[settings.effort as keyof typeof PAPER_READER_EFFORT_LABEL] ?? settings.effort }] : []),
    ...(settings.provider === "anthropic"
      ? [{ term: "Registrar solas las páginas limpias", value: settings.autoRegister ? "Sí" : "No" }]
      : []),
  ]

  return (
    <PageContainer>
      <PageHeader
        title="Lector de letra"
        description="Quién lee lo escrito a mano en los reportes de turno en papel, con qué modelo y cuánto razona."
        breadcrumb={BREADCRUMBS}
        actions={<ReaderSettingsDialog settings={settings} />}
      />
      <AdminSectionNav session={session} href="/admin/lector-letra" />
      <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
        <Card as="section" className="p-5" aria-labelledby="lector-vigente">
          <h2 id="lector-vigente" className="text-sm font-semibold">Configuración vigente</h2>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            {originText(SHOWN_FIELDS.map((field) => status.fields[field]?.source ?? "missing"))}. Lo leído se propone en{" "}
            <Link href="/mantencion/reportes-turno" className="text-[var(--color-primary-ink)] hover:underline">Reportes de turno</Link>
            , donde una persona lo revisa con la foto al lado.
          </p>
          <dl className="mt-4 divide-y divide-[var(--color-border)]">
            {rows.map((row) => (
              <div key={row.term} className="grid gap-1 py-2.5 sm:grid-cols-[14rem_1fr] sm:gap-4">
                <dt className="text-sm text-[var(--color-text-muted)]">{row.term}</dt>
                <dd className="text-sm">
                  <span className="font-medium text-[var(--color-text)]">{row.value}</span>
                  {row.note && <span className="block text-xs text-[var(--color-warning-ink)]">{row.note}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card as="section" className="p-5" aria-labelledby="lector-salida">
          <h2 id="lector-salida" className="text-sm font-semibold">Qué sale de la plataforma</h2>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            {external
              ? "Sólo los recortes de lo manuscrito (encabezado, operador y área, control de mantención y observaciones), nunca la página completa ni las firmas. Cada página se cobra a la cuenta del proveedor: son dos consultas por página."
              : "Nada: el modelo corre en el servidor de la plataforma y la lectura se hace en segundo plano."}
          </p>
        </Card>
      </div>
    </PageContainer>
  )
}

/** Lo que el diálogo necesita, sin ninguna llave, y si el lector configurado puede atender. */
async function loadReaderSettingsView(): Promise<{ view: ReaderSettingsView; ready: boolean }> {
  const [status, settings, commandCodeKey] = await Promise.all([
    readPaperReaderAdminStatus(),
    loadPaperReaderSettings(),
    loadCommandCodeApiKey(),
  ])
  // El catálogo vivo es un extra: si Command Code no responde, queda la lista de partida.
  const commandCodeModels = commandCodeKey
    ? await listCommandCodeModels(commandCodeKey)
      .then((models) => models.filter((model) => model.vision !== false).map(({ id, label }) => ({ id, label })))
      .catch(() => null)
    : null
  return {
    view: {
      status,
      provider: settings.provider,
      enabled: settings.enabled,
      model: settings.model,
      effort: settings.effort,
      autoRegister: settings.autoRegister,
      localUrl: localReaderUrl(),
      commandCodeModels,
    },
    ready: settings.config !== null,
  }
}
