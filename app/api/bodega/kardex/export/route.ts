/**
 * GET /api/bodega/kardex/export?faena=<id>&producto=<id>&from=<YYYY-MM-DD>&to=<YYYY-MM-DD>&q=<texto>&tipo=<tipo>
 *
 * Returns inventory movement history as an Excel download, scoped by RBAC.
 */
import { type NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth/auth"
import { can } from "@/lib/auth/can"
import { getKardexExport } from "@/lib/services/stock"
import { getExportMaxRows } from "@/lib/services/system-settings"
import { logger } from "@/lib/logger"
import { encodeContentDisposition } from "@/lib/utils"

/** Mismo criterio que `parseListParams`: lo que no sea `YYYY-MM-DD` se descarta
 *  en vez de viajar crudo a la consulta. */
function isoDate(raw: string | null): string | undefined {
  return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : undefined
}

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 })
  }
  // Exportar es opt-in con `warehouse:export` (decisión 2026-11-16) y sigue pidiendo ver el stock.
  if (!can(session, "warehouse:view_stock") || !can(session, "warehouse:export")) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 })
  }

  const worksiteId = req.nextUrl.searchParams.get("faena") ?? undefined
  const productId  = req.nextUrl.searchParams.get("producto") ?? undefined
  // El diálogo de exportación siempre mandó `from`/`to`; esta ruta los ignoraba,
  // así que el rango de fechas existía en pantalla y no filtraba nada.
  const from = isoDate(req.nextUrl.searchParams.get("from"))
  const to   = isoDate(req.nextUrl.searchParams.get("to"))
  // La búsqueda y el tipo de la pantalla: sin ellos el Excel bajaba más de lo que se veía.
  const q    = req.nextUrl.searchParams.get("q")?.trim().slice(0, 200) || undefined
  const type = req.nextUrl.searchParams.get("tipo") || undefined

  try {
    // Tope del ajuste `ops.export.max_rows`, no una constante local (WS7).
    const maxRows = await getExportMaxRows()
    const { buffer, filename, truncated } = await getKardexExport(
      session,
      { worksiteId, productId, from, to, q, type },
      maxRows,
    )

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": encodeContentDisposition(filename, "attachment"),
        ...(truncated ? { "X-Row-Limit-Applied": "true" } : {}),
      },
    })
  } catch (err) {
    logger.error("[bodega/kardex/export]", err)
    return NextResponse.json({ error: "Error al generar el archivo" }, { status: 500 })
  }
}
