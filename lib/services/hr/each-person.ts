/** Tareas diarias que recorren personas: una que falla no deja sin hacer a las demás. */
import { logger } from "@/lib/logger"

export async function inSeries<T>(workerIds: string[], run: (workerId: string) => Promise<T>): Promise<T[]> {
  const done: T[] = []
  for (const workerId of workerIds) done.push(await run(workerId))
  return done
}

/** Sigue con la siguiente si una falla, y dice cuántas fallaron. Del error se registra sólo la clase: el texto trae datos. */
export async function eachPerson<T>(
  task: string, workerIds: string[], run: (workerId: string) => Promise<T>,
): Promise<{ done: T[]; failed: number }> {
  let failed = 0
  const done = await inSeries(workerIds, async (workerId) => {
    try {
      return [await run(workerId)]
    } catch (error) {
      failed++
      logger.error(`[rrhh:${task}]`, { workerId, name: (error as Error)?.name, code: (error as { code?: string })?.code ?? null })
      return []
    }
  })
  return { done: done.flat(1) as T[], failed }
}
