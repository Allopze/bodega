import { redirect } from "next/navigation"
import { asc, desc } from "drizzle-orm"
import { PageContainer } from "@/components/ui/page-container"
import { db } from "@/db"
import { fuelVehicles, tollProfiles } from "@/db/schema"
import { can, requirePermission } from "@/lib/auth/can"
import { isGlobalRole } from "@/lib/auth/scope"
import { suggestProfiles } from "@/lib/fleet/tolls/suggestions"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { todayInChile } from "@/lib/utils"
import { ProfilesView, type ProfileRow } from "./profiles"

export const metadata = { title: "Perfiles de los vehículos" }

export default async function TollProfilesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission("peajes:manage").catch(() => redirect("/forbidden"))
  if (!can(session, "peajes:view") || !isGlobalRole(session) || !(await isRouteOperational("/peajes/perfiles"))) redirect("/forbidden")
  const { equipo } = await searchParams
  const today = todayInChile()
  const [fleet, profiles, suggestions] = await Promise.all([
    db.select({ id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate }).from(fuelVehicles).orderBy(asc(fuelVehicles.plate)),
    db.select().from(tollProfiles).orderBy(desc(tollProfiles.since), desc(tollProfiles.createdAt)),
    suggestProfiles(today),
  ])
  const byVehicle = Map.groupBy(profiles, (p) => p.vehicleId)
  const vehicles = fleet.map((v) => ({
    ...v,
    profiles: (byVehicle.get(v.id) ?? []).map(({ since, category, payment }) => ({ since, category, payment })),
  }))
  const rows = vehicles.flatMap(({ profiles: own, ...v }): ProfileRow[] => {
    // Vienen del más nuevo al más antiguo: es la misma elección con que se estima una pasada de hoy.
    const current = own.find((p) => p.since <= today) ?? own.at(-1)
    return current ? [{ ...v, ...current }] : []
  })
  const selected = typeof equipo === "string" && vehicles.some((v) => v.id === equipo) ? equipo : ""
  return (
    <PageContainer>
      <ProfilesView rows={rows} vehicles={vehicles} suggestions={suggestions} today={today} selected={selected} />
    </PageContainer>
  )
}
