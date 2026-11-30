/**
 * Cola de la vista asistida de OnWay: los clics y las teclas llegan al
 * navegador del servidor en el orden en que la persona los hizo.
 *
 * Antes cada evento salía como un `fetch` suelto. En el servidor cada petición
 * pasa por la sesión y por una consulta a Chromium antes de teclear, con
 * duración variable, así que dos eventos seguidos podían ejecutarse al revés:
 * un OTP «1234» escrito como «1243», o un `up` antes de su `down`. La cola
 * manda un evento sólo cuando el anterior ya respondió.
 *
 * Los movimientos del mouse se funden: si el último evento que espera turno es
 * otro movimiento, se reemplaza. Un recorrido no necesita cada punto intermedio
 * y sin esto una ráfaga de movimientos retrasaría el clic que viene detrás.
 *
 * Es puro a propósito (sin React ni `fetch` propio) para probar el orden sin
 * navegador; el diálogo le pasa la función que envía.
 */

export type OnwayQueuedInput = Record<string, unknown> & { kind: string }

/**
 * Resultado de enviar un evento. `stop` corta la cola: el desafío ya no acepta
 * entradas (se resolvió, venció o se cerró) y lo que falta no tiene a dónde ir.
 */
export type OnwaySendOutcome = "ok" | "stop"

export interface OnwayInputQueue {
  push(input: OnwayQueuedInput): void
  /** Descarta lo pendiente; lo que ya está en vuelo termina solo. */
  clear(): void
  /** Se resuelve cuando no queda nada pendiente ni en vuelo. */
  idle(): Promise<void>
}

export function createOnwayInputQueue(send: (input: OnwayQueuedInput) => Promise<OnwaySendOutcome>): OnwayInputQueue {
  const pending: OnwayQueuedInput[] = []
  let draining: Promise<void> | null = null

  async function drain(): Promise<void> {
    while (pending.length > 0) {
      const next = pending.shift()!
      let outcome: OnwaySendOutcome
      try {
        outcome = await send(next)
      } catch {
        // Un evento perdido por la red no detiene los siguientes.
        outcome = "ok"
      }
      if (outcome === "stop") pending.length = 0
    }
  }

  function start(): void {
    if (draining) return
    draining = drain().finally(() => { draining = null })
  }

  return {
    push(input) {
      const last = pending[pending.length - 1]
      if (input.kind === "move" && last?.kind === "move") pending[pending.length - 1] = input
      else pending.push(input)
      start()
    },
    clear() {
      pending.length = 0
    },
    async idle() {
      while (draining) await draining
    },
  }
}
