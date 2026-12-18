/**
 * Qué dice el historial de la nota cuando el evento no es un cambio de estado: la alta y el estado con el que ya venía la nota al
 * activarse el historial.
 */
export const EVENT_KIND_TEXT = { creada: "Nota creada", migrada: "Estado inicial del historial" } as const

/**
 * La línea de personas bajo el título del detalle: sólo quién pide. La última acción ya está en «Estado» (con su antigüedad) y en la
 * última fila del «Historial»; repetirla aquí la dejaba en tres lugares (SIM-NP-2). `requestedByName` ya viene resuelto por el
 * servidor: el nombre del usuario o, en una nota importada, el solicitante que trajo el archivo. Componente de servidor.
 */
export function NotePeopleLine({ requestedByName }: { requestedByName: string }) {
  return (
    <p className="text-sm text-[var(--color-text-muted)]">
      Pide: <span className="font-medium text-[var(--color-text)]">{requestedByName.trim() || "—"}</span>
    </p>
  )
}
