import type { ReactNode } from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { LiveRefresh } from "@/app/(app)/peajes/portales/controls"
import { isActive } from "@/app/(app)/peajes/portales/query-label"
import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import { SettingsKeyringCallout } from "@/components/admin/secret-setting-field"
import { Card } from "@/components/ui/card"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { can, requirePermission } from "@/lib/auth/can"
import { lastLogins, recentQueries, workerState } from "@/lib/fleet/tolls/board"
import { operators } from "@/lib/fleet/tolls/options"
import { tollSettingsStatus } from "@/lib/fleet/tolls/settings"
import { currentCatalog } from "@/lib/fleet/tolls/sync"
import { AccessTable } from "./accounts"
import { CatalogUpload, MailboxForm, ScheduleForm } from "./forms"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Portales de peajes" }

/**
 * Administración › Portales de peajes (2026-12-23): claves de las concesionarias, buzón de códigos, consulta mensual y
 * tarifas. Es configuración del sistema, así que vive con las demás integraciones. Lo de todos los días —pedir meses,
 * ver la cola, los perfiles de los vehículos— sigue en Control operacional › Peajes.
 */
export default async function TollSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission("admin:toll_settings").catch(() => redirect("/forbidden"))
  const { cuenta } = await searchParams
  const [status, logins, queries, worker, { id: version, catalog }] = await Promise.all([
    tollSettingsStatus(),
    lastLogins(),
    recentQueries(),
    workerState(),
    currentCatalog(),
  ])
  const testing = new Set(queries.filter((q) => isActive(q) && !q.month).map((q) => q.account))
  const accounts = Object.entries(operators).map(([key, [name]]) => ({
    key,
    name,
    hasAccess: status.accounts.includes(key),
    login: logins.get(key) ?? null,
    testing: testing.has(key),
  }))
  return (
    <PageContainer>
      <PageHeader
        title="Portales de peajes"
        description="Con qué entra la plataforma a los portales de las concesionarias, cuándo los consulta y con qué tarifas estima."
        breadcrumb={
          <Breadcrumbs
            items={[
              { label: "Inicio", href: "/dashboard" },
              { label: "Administración", href: "/admin" },
              { label: "Portales de peajes" },
            ]}
          />
        }
      />
      <AdminSectionNav session={session} href="/admin/peajes" />
      {testing.size > 0 && <LiveRefresh seconds={10} />}
      {!status.canStoreSecrets && <div className="mb-4"><SettingsKeyringCallout /></div>}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:items-start">
        <Section
          id="accesos"
          title="Accesos"
          detail={
            <>
              Usuario y clave de cada concesionaria. Se guardan cifrados.
              {can(session, "peajes:view") && <> Los meses se piden en <Link href="/peajes/portales" className="text-[var(--color-primary-ink)] hover:underline">Peajes › Portales</Link>.</>}
              {testing.size > 0 && !worker.alive && " El servicio que entra a los portales no responde: la prueba espera en la cola."}
            </>
          }
        >
          <AccessTable rows={accounts} canStoreSecrets={status.canStoreSecrets} initial={typeof cuenta === "string" ? cuenta : undefined} />
        </Section>
        <div className="grid grid-cols-1 gap-4">
          <Section id="consulta-mensual" title="Consulta mensual" detail="Cuándo pide la plataforma sola los cobros del mes anterior.">
            <ScheduleForm schedule={{ auto: status.auto, day: status.day, hour: status.hour }} />
          </Section>
          <Section id="buzon" title="Buzón de códigos" detail="Puente Industrial manda un código por correo en cada ingreso. La plataforma lo lee de este buzón.">
            <MailboxForm status={status} />
          </Section>
          <Section id="tarifas" title="Puntos de cobro y tarifas" detail="Ubicación de cada pórtico o plaza, y sus tarifas con vigencia. Con esto se estima cada pasada del GPS.">
            <CatalogUpload version={version} catalog={JSON.stringify(catalog, null, 2)} />
          </Section>
        </div>
      </div>
    </PageContainer>
  )
}

function Section({ id, title, detail, children }: { id: string; title: string; detail: ReactNode; children: ReactNode }) {
  return (
    <Card as="section" id={id} aria-labelledby={id + "-titulo"} className="scroll-mt-4 p-5">
      <h2 id={id + "-titulo"} className="text-h2">{title}</h2>
      <p className="mt-1 mb-4 text-sm text-[var(--color-text-muted)]">{detail}</p>
      {children}
    </Card>
  )
}
