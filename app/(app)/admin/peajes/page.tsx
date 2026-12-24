import type { ReactNode } from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { LiveRefresh } from "@/app/(app)/peajes/portales/controls"
import { isActive } from "@/app/(app)/peajes/portales/query-label"
import { SettingsKeyringCallout } from "@/components/admin/secret-setting-field"
import { Card } from "@/components/ui/card"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { can, requirePermission } from "@/lib/auth/can"
import { lastLogins, recentQueries, workerState } from "@/lib/fleet/tolls/board"
import { exitsStatus } from "@/lib/fleet/tolls/exits"
import { operators, tariffUrl } from "@/lib/fleet/tolls/options"
import { tollSettingsStatus } from "@/lib/fleet/tolls/settings"
import { currentCatalog } from "@/lib/fleet/tolls/sync"
import { LAYOUTS } from "@/lib/fleet/tolls/tariffs"
import { tariffProblems, tariffState } from "@/lib/fleet/tolls/watch"
import { todayInChile } from "@/lib/utils"
import { AccessTable } from "./accounts"
import { ExitTable } from "./exits"
import { CatalogUpload, MailboxForm, ScheduleForm, TariffTable } from "./forms"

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
  const [status, logins, queries, worker, { id: version, catalog }, tariffs, { exits, authorize }] = await Promise.all([
    tollSettingsStatus(),
    lastLogins(),
    recentQueries(),
    workerState(),
    currentCatalog(),
    tariffState(),
    exitsStatus(),
  ])
  const testing = new Set(queries.filter((q) => isActive(q) && !q.month).map((q) => q.account))
  const accounts = Object.entries(operators).map(([key, [name]]) => ({
    key,
    name,
    hasAccess: status.accounts.includes(key),
    login: logins.get(key) ?? null,
    testing: testing.has(key),
  }))
  const testingExit = exits.some((exit) => exit.testing)
  const today = todayInChile()
  const tariffRows = Object.keys(LAYOUTS).map((account) => {
    // La plaza que se queda antes sin tarifa manda: así no se ve al día una concesionaria a medio cargar.
    const until = catalog.points
      .filter((point) => point.account === account && point.rates.length)
      .map((point) => point.rates.map((rate) => rate.to).sort().at(-1)!)
      .sort()[0]!
    return { name: operators[account]![0], url: tariffs.accounts[account]?.url ?? tariffUrl(account), until, expired: until < today }
  })
  const byHand = catalog.points.filter((point) => !(point.account in LAYOUTS) && point.rates.length)
  const byHandNames = [...new Set(byHand.map((point) => operators[point.account]![0]))]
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
      {(testing.size > 0 || testingExit) && <LiveRefresh seconds={10} />}
      {!status.canStoreSecrets && <div className="mb-4"><SettingsKeyringCallout /></div>}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:items-start">
        <div className="grid grid-cols-1 gap-4">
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
          <Section
            id="salidas"
            title="Salidas de respaldo"
            detail={
              <>
                Si un portal no le abre al servidor, la consulta se repite por estas salidas, en este orden.
                {testingExit && !worker.alive && " El servicio que entra a los portales no responde: la prueba queda esperando."}
              </>
            }
          >
            <ExitTable rows={exits} authorize={authorize} canStoreSecrets={status.canStoreSecrets} />
          </Section>
        </div>
        <div className="grid grid-cols-1 gap-4">
          <Section id="consulta-mensual" title="Consulta mensual" detail="Cuándo pide la plataforma sola los cobros del mes anterior.">
            <ScheduleForm schedule={{ auto: status.auto, day: status.day, hour: status.hour }} />
          </Section>
          <Section id="buzon" title="Buzón de códigos" detail="Puente Industrial manda un código por correo en cada ingreso. La plataforma lo lee de este buzón.">
            <MailboxForm status={status} />
          </Section>
          <Section
            id="tarifas"
            title="Tarifas y puntos de cobro"
            detail="La plataforma revisa cada día los tarifarios del MOP y carga sola los precios nuevos. Los feriados se calculan según la ley. Con esto se estima cada pasada del GPS."
          >
            <TariffTable rows={tariffRows} problems={tariffProblems(tariffs)} checkedAt={tariffs.checkedAt} failedSince={tariffs.failedSince} />
            <details className="mt-4 border-t border-[var(--color-border)] pt-4">
              <summary className="min-h-11 cursor-pointer py-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">
                Cargar tarifas o puntos a mano
              </summary>
              <div className="mt-3 space-y-4">
                <p className="text-sm text-[var(--color-text-muted)]">
                  Para un punto nuevo, un tarifario que no se pudo leer o un feriado de un solo año.
                  {byHandNames.length > 0 &&
                    ` ${new Intl.ListFormat("es-CL").format(byHandNames)} cobran por horario y sus tarifas sólo se cargan aquí${byHand.some((point) => point.reviewed) ? "" : "; hoy no se usan para estimar"}.`}
                </p>
                <CatalogUpload version={version} catalog={JSON.stringify(catalog, null, 2)} />
              </div>
            </details>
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
