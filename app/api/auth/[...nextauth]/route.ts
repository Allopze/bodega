import type { NextRequest } from "next/server"
import { handlers } from "@/lib/auth/auth"
import { dropEarlyRenewal } from "@/lib/auth/session-renewal"

export const { POST } = handlers

/** `GET /api/auth/session` también vuelve a escribir la sesión, y la página la consulta cada vez que la pestaña vuelve a verse. */
export async function GET(request: NextRequest) {
  const response = await handlers.GET(request)
  if (response.ok && request.nextUrl.pathname.endsWith("/session")) {
    const session = await response.clone().json() as { user?: { sessionRenewedAt?: number } } | null
    dropEarlyRenewal(response, session?.user?.sessionRenewedAt)
  }
  return response
}
