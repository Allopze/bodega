export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { guardPermission } from "@/lib/auth/can"
import { deviceCredentialRequestSchema, type DeviceCredentialResponse } from "@/lib/mantencion/contracts"
import { DeviceReissueBlockedError, issueDeviceCredential } from "@/lib/services/mantencion/device-credentials"
import { issueResponse, NO_STORE, readJsonBody } from "@/lib/services/mantencion/sync-http"
import { consumeFixedWindowLimit } from "@/lib/services/rate-limit"
import { logger } from "@/lib/logger"

/**
 * Cada credencial nueva dura 30 días y revocar invalida todas las de la cuenta, así que
 * pedirlas sin tope acumula credenciales vivas. Un teléfono pide una por cuenta y por
 * renovación: 20 por hora y cuenta sobran de sobra.
 */
const DEVICE_ISSUE_LIMIT = { maxAttempts: 20, lockMs: 60 * 60_000 } as const

/**
 * HEAD /api/mantencion/dispositivo — la consulta de hora del arranque de la app
 * (`lib/mantencion/client/freshness.ts`): sólo importa la cabecera `Date` del
 * servidor, para medir la edad del HTML sin el reloj del teléfono. Responde 204
 * sin cuerpo ni datos. Sin este método respondía 405, y el navegador lo anotaba
 * como error de consola en cada arranque. El proxy ya exige sesión en `/api`.
 */
export function HEAD() {
  return new Response(null, { status: 204, headers: NO_STORE })
}

/**
 * POST /api/mantencion/dispositivo — emite la credencial de dispositivo de la
 * app del mecánico. NO es pública: el proxy ya exige sesión y mismo origen, y
 * aquí se vuelve a exigir el permiso. La credencial se entrega UNA vez; en la
 * base sólo queda su huella. Emitir otra para el mismo (cuenta, dispositivo)
 * revoca la anterior.
 */
export async function POST(request: Request) {
  const guard = await guardPermission("mant:app:use")
  if (guard.error || !guard.session) return NextResponse.json(guard.error ?? { ok: false, message: "No tienes permisos para realizar esta acción" }, { status: 403, headers: NO_STORE })

  const user = guard.session.user
  const limit = await consumeFixedWindowLimit(`mant-device-issue:${user.id}`, DEVICE_ISSUE_LIMIT)
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, code: "rate_limited", message: "Pediste demasiadas credenciales seguidas. Espera una hora o avisa a jefatura." },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(60 * 60) } },
    )
  }

  const body = await readJsonBody(request)
  if (!body.ok) return body.response
  const parsed = deviceCredentialRequestSchema.safeParse(body.body)
  if (!parsed.success) return issueResponse(parsed.error)

  try {
    const credential = await issueDeviceCredential({
      userId: user.id,
      deviceId: parsed.data.deviceId,
      label: parsed.data.label ?? null,
      actorEmail: user.email ?? null,
      // Sin la marca de inicio (sesión anterior a AUTH-003) se cierra: se pide entrar de nuevo.
      sessionIssuedAt: user.sessionIssuedAt ?? 0,
    })
    const response: DeviceCredentialResponse = {
      token: credential.token,
      expiresAt: credential.expiresAt,
      user: { id: user.id, name: user.name ?? "", email: user.email ?? "" },
    }
    return NextResponse.json(response, { headers: NO_STORE })
  } catch (error) {
    if (error instanceof DeviceReissueBlockedError) {
      return NextResponse.json({ ok: false, code: "revoked", message: error.message }, { status: 403, headers: NO_STORE })
    }
    logger.error("[mantencion:dispositivo]", error)
    return NextResponse.json(
      { ok: false, code: "error", message: "No se pudo emitir la credencial del dispositivo. Reintenta." },
      { status: 500, headers: NO_STORE },
    )
  }
}
