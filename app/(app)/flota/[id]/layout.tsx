import type { ReactNode } from "react"
import { redirect } from "next/navigation"
import { requireRecord } from "@/lib/routing/require-record"
import { fuelVehicles } from "@/db/schema"
import { auth } from "@/lib/auth/auth"
import { canAny } from "@/lib/auth/can"
import { VEHICLE_FICHA_PERMISSIONS } from "@/lib/services/vehicle-ficha"

/**
 * Existe sólo para fijar el 404 real.
 *
 * La página de detalle vive dentro de la frontera de Suspense que crea su
 * `loading.tsx`, así que su `notFound()` llega cuando la cabecera `200 OK` ya
 * se envió. Este layout se renderiza por fuera de esa frontera: comprueba la
 * existencia primero y el estado HTTP dice la verdad, sin sacrificar el
 * esqueleto de carga. Ver `lib/routing/require-record.ts`.
 *
 * TRV-14: el permiso va ANTES de la existencia. Con `requireRecord` primero, cualquier
 * sesión distinguía por 404 o 200 si un id de vehículo existía. Acá basta con tener el permiso de
 * alguna de las áreas de la ficha (Flota, Mantención o Combustible); la puerta de cada pestaña
 * (`openVehicleFichaArea`) sigue decidiendo por área y por faena.
 */
export default async function Layout({
  children,
  params,
}: {
  children: ReactNode
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const session = await auth()
  if (!session || !canAny(session, ...VEHICLE_FICHA_PERMISSIONS)) redirect("/forbidden?desde=%2Fflota")
  await requireRecord(fuelVehicles, fuelVehicles.id, id)
  return children
}
