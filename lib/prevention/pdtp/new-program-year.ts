/**
 * Qué año proponer al crear un programa preventivo. Puro y sin base, lo comparten
 * la página, el formulario y el servicio.
 *
 * Antes se saltaba todo año con programa, también los que estaban en borrador:
 * con 2026, 2027 y 2028 sin activar se proponía 2029, y cada visita invitaba a
 * crear un año más en vez de terminar el que ya existía (producción, 2026-12-23).
 */

export type NewProgramYearRow = { year: number; version: number; status: string; activatedAt: string | null }

/** Existe, no rige y todavía se puede terminar; un rechazado se corrige y se vuelve a enviar. */
export function isPdtpProgramInProgress(status: string): boolean {
  return isUnactivatedPdtpStatus(status) || status === "rejected"
}

/** Un programa que ya existe y todavía no rige: se continúa, no se crea otro. */
export function isUnactivatedPdtpStatus(status: string): boolean {
  return status === "draft" || status === "in_review"
}

/**
 * Un programa archivado que nunca rigió no ocupa su año: se puede crear otro.
 * Antes el año quedaba perdido, porque archivado no se edita ni se reabre.
 */
export function isPdtpArchivedUnused(program: Pick<NewProgramYearRow, "status" | "activatedAt">): boolean {
  return program.status === "archived" && program.activatedAt === null
}

/**
 * El programa que ocupa un año: el activo o, si no hay, su última versión.
 * Una revisión v2 en borrador no esconde que la v1 sigue vigente.
 */
export function pdtpProgramOfYear<T extends NewProgramYearRow>(programs: readonly T[], year: number): T | null {
  const ofYear = programs.filter((program) => program.year === year && !isPdtpArchivedUnused(program))
  return ofYear.find((program) => program.status === "active")
    ?? ofYear.sort((left, right) => right.version - left.version)[0]
    ?? null
}

/** Programas sin activar desde `fromYear`, uno por año y en orden: lo que queda por terminar. */
export function listUnactivatedPdtpPrograms<T extends NewProgramYearRow>(programs: readonly T[], fromYear: number): T[] {
  return [...new Set(programs.map((program) => program.year))]
    .filter((year) => year >= fromYear)
    .sort((left, right) => left - right)
    .map((year) => pdtpProgramOfYear(programs, year))
    .filter((program) => program !== null)
    .filter((program) => isUnactivatedPdtpStatus(program.status))
}

/** El último programa archivado sin usar de un año que quedó libre; `null` si el año está ocupado o nunca tuvo programa. */
export function replaceablePdtpProgramOfYear<T extends NewProgramYearRow>(programs: readonly T[], year: number): T | null {
  if (pdtpProgramOfYear(programs, year)) return null
  return programs.filter((program) => program.year === year).sort((left, right) => right.version - left.version)[0] ?? null
}

/** El primer año sin programa desde `fromYear`. */
export function nextFreePdtpYear(programs: readonly NewProgramYearRow[], fromYear: number): number {
  let year = fromYear
  while (pdtpProgramOfYear(programs, year)) year++
  return year
}

/**
 * El año con que abre el formulario: el pedido o el en curso, avanzando sólo sobre
 * los que ya tienen programa vigente o cerrado. En uno sin activar se detiene,
 * porque ahí lo que corresponde es continuarlo.
 */
export function resolveNewPdtpProgramYear(
  programs: readonly NewProgramYearRow[],
  options: { requestedYear: number | null; currentYear: number },
): { year: number; notice: string | null } {
  const start = options.requestedYear ?? options.currentYear
  let year = start
  for (let program = pdtpProgramOfYear(programs, year); program && !isUnactivatedPdtpStatus(program.status); program = pdtpProgramOfYear(programs, year)) year++
  if (year === start) return { year, notice: null }
  const skipped = Array.from({ length: year - start }, (_, index) => start + index)
  const taken = skipped.length === 1
    ? `El año ${skipped[0]} ya tiene programa.`
    : `Los años ${skipped.slice(0, -1).join(", ")} y ${skipped.at(-1)} ya tienen programa.`
  return { year, notice: pdtpProgramOfYear(programs, year) ? taken : `${taken} Se propone ${year}.` }
}
