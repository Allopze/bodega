import { sqlStateOf } from "@/lib/services/mantencion/parts/db-errors"

/** Falla de una corrida completa. `code` no lleva datos de nadie: se puede guardar y registrar. */
export class HrTransferFailure extends Error {
  constructor(readonly code: string) {
    super(code)
    this.name = "HrTransferFailure"
  }
}

/** Lo que se puede registrar de un error. Su mensaje no: el de la base repite los valores de la fila. */
export function errorCodeOf(error: unknown): string {
  if (error instanceof HrTransferFailure) return error.code
  return sqlStateOf(error) ?? (error instanceof Error ? error.name : "unknown")
}
