/** Avisos diarios de RR. HH. Dueña: línea 5. Los llama la tarea `rrhh-diario`. */
const pending = (): never => { throw new Error("Pendiente: línea 5") }

/** Contratos que terminan en 30, 15 y 5 días y vacaciones acumuladas (art. 70). Repetirla el mismo día no repite avisos. */
export async function runHrDailyAlerts(_now?: Date): Promise<{ contractEndings: number; accumulated: number }> { return pending() }
