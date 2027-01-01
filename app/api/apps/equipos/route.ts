/**
 * GET /api/apps/equipos — los equipos cuya ficha puede abrir quien mira, para el
 * buscador «Ir a…». Vive bajo `/api/apps` y no bajo `/api/flota` porque el
 * interruptor del módulo Flota cerraría `/api/flota`, y quien ve sólo Combustible
 * o Mantención también abre fichas.
 */
import { NextResponse } from "next/server"
import { auth } from "@/lib/auth/auth"
import { listSearchableVehicles } from "@/lib/services/vehicle-search"

export const dynamic = "force-dynamic"

export async function GET() {
  const session = await auth()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  return NextResponse.json(
    { vehicles: await listSearchableVehicles(session) },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
