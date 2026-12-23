import type { ReactNode } from "react"
import Link from "next/link"
import { redirect } from "next/navigation"
import { asc, desc } from "drizzle-orm"
import { PageContainer } from "@/components/ui/page-container"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { db } from "@/db"
import { fuelVehicles, tollProfiles } from "@/db/schema"
import { can, requirePermission } from "@/lib/auth/can"
import { isGlobalRole } from "@/lib/auth/scope"
import { tollSettingsStatus } from "@/lib/fleet/tolls/settings"
import { suggestProfiles } from "@/lib/fleet/tolls/suggestions"
import { currentCatalog } from "@/lib/fleet/tolls/sync"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { todayInChile } from "@/lib/utils"
import { ProfileForm, Suggestions } from "./profiles"
import { MailboxForm, ScheduleForm } from "./schedule"
import { BatchUpload, CatalogUpload } from "./uploads"

export const metadata = { title: "Configuración de peajes" }

export default async function TollSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission("peajes:manage").catch(() => redirect("/forbidden"))
  if (!can(session, "peajes:view") || !isGlobalRole(session) || !(await isRouteOperational("/peajes/configuracion"))) redirect("/forbidden")
  const { equipo } = await searchParams
  const today = todayInChile()
  const [vehicles, profiles, { id: version, catalog }, suggestions, status] = await Promise.all([
    db.select({ id: fuelVehicles.id, plate: fuelVehicles.plate }).from(fuelVehicles).orderBy(asc(fuelVehicles.plate)),
    db.select().from(tollProfiles).orderBy(desc(tollProfiles.since), desc(tollProfiles.createdAt)),
    currentCatalog(),
    suggestProfiles(today),
    tollSettingsStatus(),
  ])
  const byVehicle = Map.groupBy(profiles, (p) => p.vehicleId)
  const selected = typeof equipo === "string" && vehicles.some((v) => v.id === equipo) ? equipo : ""
  const form = <ProfileForm vehicles={vehicles.map((v) => ({ ...v, profiles: byVehicle.get(v.id) ?? [] }))} today={today} selected={selected} />
  return (
    <PageContainer>
      <PageHeader
        title="Configuración de peajes"
        breadcrumb={
          <Breadcrumbs
            items={[
              { label: "Control operacional", href: "/control-operacional" },
              { label: "Peajes", href: "/peajes" },
              { label: "Configuración" },
            ]}
          />
        }
        description="Cuándo se consultan los portales y con qué datos se calcula cada peaje."
      />
      <div className="max-w-5xl divide-y divide-[var(--color-border)]">
        <Block
          title="Consulta mensual"
          detail={<>El usuario y la clave de cada concesionaria se guardan en <Link href="/peajes/portales" className="underline underline-offset-2">Portales</Link>.</>}
        >
          <ScheduleForm schedule={{ auto: status.auto, day: status.day, hour: status.hour }} />
        </Block>
        <Block title="Buzón de códigos" detail="Puente Industrial manda un código por correo en cada ingreso. La plataforma lo lee de este buzón.">
          <MailboxForm status={status} />
        </Block>
        <Block title="Perfiles de los vehículos" detail="La categoría y la forma de pago con que se estima cada pasada del GPS. Un perfil nuevo rige desde su fecha y no cambia lo anterior." id="perfiles">
          <div className="space-y-8">
            {/* Quien llega desde la ficha de un vehículo viene a registrar el suyo: el formulario va primero. */}
            {selected && form}
            <Suggestions items={suggestions} />
            {!selected && form}
          </div>
        </Block>
        <Block title="Puntos de cobro y tarifas" detail="Ubicación de cada pórtico o plaza, y sus tarifas con vigencia.">
          <CatalogUpload version={version} catalog={JSON.stringify(catalog, null, 2)} />
        </Block>
        <Block title="Cobros anteriores" detail="Para meses que se leyeron fuera de la plataforma. Lo que entregue un portal siempre pesa más.">
          <BatchUpload />
        </Block>
      </div>
    </PageContainer>
  )
}

function Block({ title, detail, id, children }: { title: string; detail: ReactNode; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="grid gap-4 py-7 first:pt-0 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-10">
      <div>
        <h2 className="text-h2">{title}</h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">{detail}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}
