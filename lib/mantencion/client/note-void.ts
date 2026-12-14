import type { VoidOwnNote } from "../contracts"
import { canSync, getAccount, markAccountNeedsLogin } from "./accounts"
import { postVoidOwnNote } from "./api"
import { refreshCatalog } from "./catalog-sync"
import { isOnline, reportReachable } from "./signal"

/**
 * Anular el propio pedido de repuestos mientras siga «Enviada» (MEC-COR-4). A diferencia de «Pedir corrección» o de un pedido nuevo,
 * NO va por la cola: depende del estado actual de la nota (si la jefatura la aceptó mientras tanto, ya no se puede), así que se hace
 * contra el servidor, ahora, y se contesta con lo que dijo. Sin señal no se hace y se dice por qué: no se deja «pendiente» una
 * anulación que al llegar horas después podría anular algo que ya se aceptó.
 */

export const VOID_NOTE_OFFLINE_MESSAGE = "Necesitas señal para anular el pedido."
const SESSION_MESSAGE = "Tu sesión venció. Entra de nuevo para anular el pedido."

export type VoidNoteOutcome = { ok: true } | { ok: false; message: string }

export async function voidOwnNote(userId: string, input: VoidOwnNote, fetchImpl?: typeof fetch): Promise<VoidNoteOutcome> {
  if (!isOnline()) return { ok: false, message: VOID_NOTE_OFFLINE_MESSAGE }
  const account = await getAccount(userId)
  if (!account || !canSync(account)) return { ok: false, message: SESSION_MESSAGE }
  const result = await postVoidOwnNote(account.token, input, fetchImpl)
  switch (result.kind) {
    case "ok":
      reportReachable(true)
      // «Mis notas» la pasa a «Anulada» con el catálogo nuevo: se baja ahora, sin esperar el ciclo de 10 minutos.
      void refreshCatalog(userId, fetchImpl ? { fetchImpl } : {})
      return { ok: true }
    case "auth":
      await markAccountNeedsLogin(userId)
      return { ok: false, message: SESSION_MESSAGE }
    case "forbidden":
    case "reject":
      return { ok: false, message: result.message }
    case "retry":
      reportReachable(!result.network)
      return { ok: false, message: result.network ? VOID_NOTE_OFFLINE_MESSAGE : "La plataforma no respondió. Intenta de nuevo en un momento." }
  }
}
