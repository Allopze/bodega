import { verifyCronSecret } from "@/lib/security/cron-auth"
import { isRouteOperational } from "@/lib/services/module-toggles"
import { receiveBatch, BatchError } from "@/lib/fleet/tolls/import"

export async function POST(req: Request) {
  const token = process.env.PEAJES_TOKEN
  if (!token || !verifyCronSecret(req.headers.get("authorization"), token))
    return new Response(null, { status: 401 })
  if (!(await isRouteOperational("/flota/peajes"))) return new Response(null, { status: 503 })
  const size = Number(req.headers.get("content-length"))
  if (!Number.isSafeInteger(size) || size <= 0 || size > 26 * 1024 * 1024)
    return new Response(null, { status: 413 })
  try {
    return Response.json(await receiveBatch(await req.text(), "peajes-scrapper", req.headers))
  } catch (e) {
    if (e instanceof SyntaxError || e instanceof BatchError)
      return Response.json({ error: "Lote inválido" }, { status: 422 })
    throw e
  }
}
