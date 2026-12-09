/**
 * Lo que la pantalla de alcotest recibe de cada control. Se arma en el servidor
 * y decide QUÉ viaja al navegador: la lista nunca lleva el nombre de la persona
 * (iniciales e ID corto), y el nombre completo y el valor medido sólo llegan a
 * quien registra controles. Un resultado de alcohol es un dato reservado.
 */
import { alcotestSubjectLabel, isLegacyAlcotest } from "@/lib/prevention/alcotest-control"

export type AlcotestRowView = {
  id: string
  worksiteId: string
  performedAt: string
  shift: string
  result: "negativo" | "positivo"
  procedureCode: string
  equipmentId: string | null
  /** Iniciales + ID corto. Es lo único que lleva la lista. */
  subjectLabel: string
  isThirdParty: boolean
  /** Nombre completo: sólo para quien registra controles. */
  subjectFullName: string | null
  selectionMethod: string | null
  consent: string | null
  /** Valor medido y su unidad: sólo para quien registra. */
  numericResult: number | null
  resultUnit: string | null
  /** Versión del RIOHS con que se hizo el control, o `null` si es anterior. */
  riohsVersion: number | null
  /** Control anterior a estos campos. */
  legacy: boolean
}

type TestRow = {
  id: string
  worksiteId: string
  performedAt: string
  shift: string
  result: string
  procedureCode: string
  equipmentId: string | null
  testedWorkerId: string | null
  testedPersonName: string | null
  selectionMethod: string | null
  consent: string | null
  numericResult: number | null
  resultUnit: string | null
  riohsVersionId: string | null
}

type WorkerRow = { id: string; firstName: string; lastName: string }

export function buildAlcotestRows(args: {
  tests: readonly TestRow[]
  workers: readonly WorkerRow[]
  riohsVersions: ReadonlyMap<string, number>
  /** `prevention:alcotest:register`: ve el nombre completo y el valor medido. */
  canSeeIdentity: boolean
}): AlcotestRowView[] {
  const workerById = new Map(args.workers.map((worker) => [worker.id, worker]))
  return args.tests.map((test) => {
    const worker = test.testedWorkerId ? workerById.get(test.testedWorkerId) : undefined
    const workerName = worker ? `${worker.firstName} ${worker.lastName}` : null
    return {
      id: test.id,
      worksiteId: test.worksiteId,
      performedAt: test.performedAt,
      shift: test.shift,
      result: test.result === "positivo" ? "positivo" : "negativo",
      procedureCode: test.procedureCode,
      equipmentId: test.equipmentId,
      subjectLabel: alcotestSubjectLabel({
        workerId: test.testedWorkerId,
        workerName,
        thirdPartyName: test.testedPersonName,
        testId: test.id,
      }),
      isThirdParty: !test.testedWorkerId,
      subjectFullName: args.canSeeIdentity
        ? (workerName ?? test.testedPersonName ?? (test.testedWorkerId ? "Persona que ya no está en la dotación" : null))
        : null,
      selectionMethod: test.selectionMethod,
      consent: test.consent,
      numericResult: args.canSeeIdentity ? test.numericResult : null,
      resultUnit: args.canSeeIdentity ? test.resultUnit : null,
      riohsVersion: test.riohsVersionId ? (args.riohsVersions.get(test.riohsVersionId) ?? null) : null,
      legacy: isLegacyAlcotest(test),
    }
  })
}
