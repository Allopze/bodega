import { describe, expect, it } from "vitest"
import { accruedVacationDays } from "@/lib/hr/balance"
import { computeRutDv } from "@/lib/rut"
import { addDaysToPlainDate } from "@/lib/utils"
import { fingerprintOf } from "../hr-mapping"
import { chomeBalance, type AbsenceRow, type OutboxRow, type PersonPlan, type PersonState, type PlanContext } from "../hr-plan"
import { mergeField, planPerson } from "../hr-planner"
import { groupSnapshot, TRANSFER_KEYS, type Directory, type HrSnapshot } from "../hr-snapshot"
import { FakeTalana, rawAbsence, rawBalance, rawContract, rawPermit, rawPerson, rawVacation } from "./fake-talana"

const TODAY = "2026-12-14"
const rutOf = (body: number) => `${body}-${computeRutDv(String(body))}`
const RUT = rutOf(91000001)
const BOSS = rutOf(91000005)

const directory: Directory = {
  workerIdsByRut: new Map([[RUT, ["w"]], [BOSS, ["boss"]]]), workerIdByPerson: new Map(), workerIdByContract: new Map(), worksiteIdFor: () => "ws",
}

async function read(talana: FakeTalana, who: Directory = directory) {
  const client = talana.client()
  const snapshot: HrSnapshot = {
    people: await client.listPeople(TODAY), contracts: await client.listContracts(), vacations: await client.listVacations(),
    absences: await client.listAbsences(), balances: await client.listBalances(),
  }
  return groupSnapshot(snapshot, who)
}

const newcomer: PersonState = {
  workerId: "w", worksiteId: "ws", worksiteIsOpen: false, isActive: true, person: null, contracts: [], absences: [], entries: [], outbox: [],
}

async function plan(state: PersonState, talana: FakeTalana, extra: Partial<PlanContext> = {}): Promise<PersonPlan> {
  const { current, former, unreadable, uncertain } = await read(talana)
  return planPerson(state, (current[0] ?? former.get(state.workerId))!, {
    runId: "run", now: `${TODAY}T10:00:00Z`, today: TODAY, contacts: "real", isCompanyEmail: () => false,
    former: new Set(former.keys()), unreadable, uncertain, unexplained: new Map(), explainedWithoutBalance: new Set(), ...extra,
  })
}

/** Una persona con contrato y 10 días al 14 de diciembre. */
function talanaWith(change: Partial<Pick<FakeTalana, "vacations" | "absences" | "balances">> = {}) {
  return Object.assign(new FakeTalana(), {
    people: [rawPerson({ id: 1, rut: RUT })], contracts: [rawContract(1, 1, RUT)], balances: [rawBalance(1, RUT, 10, 0, TODAY)], ...change,
  })
}

/** Ya trasladada y con sus ausencias en Chome. */
async function inChome(talana = talanaWith()): Promise<PersonState> {
  const { rows } = await plan({ ...newcomer, worksiteIsOpen: true }, talana)
  for (const entry of rows.entries) entry.updatedAt = `${TODAY} 10:00:00+00`
  return { ...newcomer, worksiteIsOpen: true, ...rows }
}

const chomeAbsence = (id: string, day: string, extra: Partial<AbsenceRow> = {}): AbsenceRow => ({
  id, workerId: "w", type: "vacaciones", vacationBucket: "normal", startsOn: day, endsOn: day, unit: "dias", businessDays: 1, calendarDays: 1,
  status: "aprobada", source: "chome", inOpening: false, ...extra,
})
const send = (absenceId: string, extra: Partial<OutboxRow> = {}): OutboxRow =>
  ({ id: `out-${extra.operation ?? "crear"}-${absenceId}`, absenceId, operation: "crear", status: "pendiente", ...extra })
const statuses = (result: PersonPlan) => Object.fromEntries(result.rows.outbox.map((row) => [row.id, row.status]))
const reasons = (result: PersonPlan) => result.items.flatMap((item) => (item.outcome === "diferencia" ? [item.reasonCode] : []))
const listed = (result: PersonPlan) => result.items.filter((item) => item.outcome !== "por_resolver").map(({ entity, outcome, reasonCode, detail }) =>
  [entity, outcome, reasonCode, ...(detail.campos as string[] | undefined ?? [])].filter(Boolean).join(" "))
/** Por dato: creadas, cambiadas, iguales y las que ya no están. */
const tally = ({ counts }: PersonPlan) => TRANSFER_KEYS.map((key) => Object.values(counts[key]).join(""))

describe("fusión de un campo", () => {
  const base = fingerprintOf("viejo")
  it.each([
    ["iguales: sólo avanza la base", "x", "x", undefined, { value: "x", conflict: false }],
    ["sin base y Chome vacío: entra", null, "nuevo", undefined, { value: "nuevo", conflict: false }],
    ["sin base y los dos con dato: queda el de Chome", "chome", "nuevo", undefined, { value: "chome", conflict: true }],
    ["Talana no cambió: queda lo que se corrigió en Chome", "chome", "viejo", base, { value: "chome", conflict: false }],
    ["alguien lo borró en Chome y Talana no cambió: sigue vacío", null, "viejo", base, { value: null, conflict: false }],
    ["Chome sigue como lo dejó Talana: entra el nuevo", "viejo", "nuevo", base, { value: "nuevo", conflict: false }],
    ["cambiaron los dos: queda el de Chome y se avisa", "chome", "nuevo", base, { value: "chome", conflict: true }],
    ["Talana lo trae vacío: no borra", "viejo", null, base, { value: "viejo", conflict: false }],
  ])("%s", (_name, current, talana, previous, expected) => {
    const result = mergeField<string>(current, talana, previous, [fingerprintOf(talana)])
    expect(result).toMatchObject(expected)
    // El conflicto se dice una vez: con la base al día, mañana ya no lo es.
    if (result.conflict) expect(mergeField<string>(result.value, talana, result.base, [fingerprintOf(talana)]).conflict).toBe(false)
  })
})

describe("de quién es cada fila", () => {
  it("en los cinco datos, recibidos = pasan + quedan fuera + rechazados", async () => {
    const [left, unknown, twin] = [rutOf(91000002), rutOf(91000003), rutOf(91000004)]
    const talana = new FakeTalana()
    talana.people = [
      rawPerson({ id: 1, rut: RUT }), rawPerson({ id: 2, rut: left }), rawPerson({ id: 3, rut: unknown }),
      rawPerson({ id: 4, rut: twin }), rawPerson({ id: 5, rut: twin }), rawPerson({ id: 6, rut: "1-1" }), { nombre: "sin id" },
    ]
    const inactive = { activo: false, finiquitado: true, hasta: "2026-10-31" }
    talana.contracts = [
      rawContract(1, 1, RUT), rawContract(2, 1, RUT, inactive), rawContract(3, 2, left, inactive), rawContract(4, 3, unknown),
      rawContract(5, 4, twin), rawContract(6, 5, twin), rawContract(7, 6, "1-1"), rawContract(8, 99, rutOf(91000009)), rawContract(9, 1, RUT, { activo: "?" }),
    ]
    talana.vacations = [
      rawVacation(1, 1, RUT, "2026-12-07", "2026-12-07", 1), rawVacation(2, 1, RUT, "2026-12-09", "2026-12-09", 1, { tipoVacaciones: "otras" }),
      rawVacation(3, 1, RUT, "nunca", "2026-12-09", 1), rawVacation(4, 2, left, "2026-10-05", "2026-10-05", 1), rawVacation(5, 3, unknown, "2026-10-05", "2026-10-05", 1),
    ]
    talana.absences = [
      rawAbsence(1, 1, RUT, "2026-11-02", "2026-11-03", 2), rawAbsence(2, 1, RUT, "2026-11-04", "2026-11-04", 1, { estado: "En revisión" }),
      rawAbsence(3, 2, left, "2026-10-06", "2026-10-06", 1), rawAbsence(4, 99, rutOf(91000009), "2026-10-06", "2026-10-06", 1),
    ]
    talana.balances = [
      rawBalance(1, RUT, 10), rawBalance(2, left, 3), rawBalance(3, unknown, 4), rawBalance(4, twin, 5), rawBalance(5, twin, 5, 0, "2026-12-01", { error: "x" }),
    ]
    const { counts, items, current } = await read(talana, {
      ...directory, workerIdsByRut: new Map([[RUT, ["w"]], [left, ["w-left"]], [twin, ["w-twin"]]]),
    })
    const totals = Object.fromEntries(TRANSFER_KEYS.map((key) => [key, Object.values(counts[key])]))
    expect(totals).toEqual({
      //          recibidos, pasan, quedan fuera, rechazados
      personas:    [7, 1, 1, 5],
      contratos:   [9, 2, 1, 6],
      saldos:      [5, 1, 1, 3],
      vacaciones:  [5, 1, 1, 3],
      ausencias:   [4, 1, 1, 2],
    })
    for (const key of TRANSFER_KEYS) {
      const { received, ...parts } = counts[key]
      expect(Object.values(parts).reduce((sum, value) => sum + value)).toBe(received)
    }
    expect(current).toHaveLength(1)
    expect(items.map((item) => item.reasonCode)).toEqual(expect.arrayContaining([
      "dato_ilegible", "sin_trabajador", "rut_repetido", "rut_invalido", "saldo_sin_contrato",
    ]))
    // De quien no vino en la lista de personas se avisa una vez, no por cada fila.
    expect(items.filter((item) => item.reasonCode === "persona_desconocida")).toMatchObject([{ entity: "persona", workerId: null, externalId: "per:99" }])
  })

  it("si le cambian el RUT en Talana no pasa: ni queda dos veces ni se mezcla con otra persona", async () => {
    const other = rutOf(91000002)
    const known = { ...directory, workerIdByPerson: new Map([[1, "w"]]) }
    const talana = talanaWith()
    talana.people = [rawPerson({ id: 1, rut: other })]
    const nobody: Directory["workerIdsByRut"] = new Map([[RUT, ["w"]]])
    const someoneElse: Directory["workerIdsByRut"] = new Map([[RUT, ["w"]], [other, ["w-other"]]])
    for (const workerIdsByRut of [nobody, someoneElse]) {
      const { current, items, counts } = await read(talana, { ...known, workerIdsByRut })
      expect(current).toEqual([])
      expect(items).toMatchObject([{ outcome: "rechazado", reasonCode: "rut_cambiado", workerId: "w", externalId: "per:1" }])
      for (const key of ["personas", "contratos", "saldos"] as const) expect(counts[key]).toEqual({ received: 1, current: 0, archived: 0, rejected: 1 })
    }
    // De quien ya se trasladó se sabe quién es, aunque su RUT venga malo o repetido.
    talana.people = [rawPerson({ id: 1, rut: "1-1" })]
    expect((await read(talana, known)).items).toMatchObject([{ reasonCode: "rut_invalido", workerId: "w" }])
    talana.people = [rawPerson({ id: 1, rut: other })]
    expect((await read(talana, { ...known, workerIdsByRut: new Map([[other, ["w", "w-other"]]]) })).items).toMatchObject([{ reasonCode: "rut_repetido", workerId: "w" }])
    // Corregido también en Chome, es ella.
    expect((await read(talana, { ...known, workerIdsByRut: new Map([[other, ["w"]]]) })).current).toMatchObject([{ workerId: "w", personId: 1 }])
  })

  it("dos fichas de la misma persona son una: manda la del contrato vigente, y lo de la otra no se da por desaparecido", async () => {
    const talana = talanaWith({ vacations: [rawVacation(1, 1, RUT, "2026-12-07", "2026-12-07", 1), rawVacation(7, 7, RUT, "2025-02-03", "2025-02-03", 1)] })
    talana.contracts.push(rawContract(7, 7, RUT, { activo: false, finiquitado: true }))
    talana.balances.push(rawBalance(7, RUT, 3))
    const [person] = talana.people
    // Es suya porque su contrato ya está en Chome, aunque en esa ficha el RUT cambie.
    const known = { ...directory, workerIdByContract: new Map([["con:7", "w"]]) }
    for (const rut of [RUT, rutOf(91000002)]) {
      talana.people = [rawPerson({ id: 7, rut }), person!]
      const { current, former, counts, items } = await read(talana, known)
      expect(current).toMatchObject([{ workerId: "w", personId: 1, balance: { normal: 10 } }])
      expect(current[0]!.contracts.map((contract) => contract.externalId)).toEqual(["con:1", "con:7"])
      expect(current[0]!.absences.map((absence) => absence.externalId)).toEqual(["vac:1", "vac:7"])
      expect([...former]).toEqual([])
      expect(counts).toMatchObject({ personas: { current: 1, archived: 1 }, contratos: { current: 2 }, saldos: { current: 1, archived: 1 }, vacaciones: { current: 2 } })
      // Los días que le quedaron en la antigua los revisa una persona.
      expect(items).toMatchObject([{ reasonCode: "saldo_sin_contrato", externalId: "per:7" }])
    }
    // Si ninguna tiene contrato, sigue la que ya estaba en Chome.
    talana.contracts = talana.contracts.map((contract) => ({ ...contract, activo: false }))
    const left = await read(talana, { ...known, workerIdByPerson: new Map([[1, "w"]]) })
    expect(left.former.get("w")).toMatchObject({ personId: 1, contracts: [{ externalId: "con:1" }, { externalId: "con:7" }] })
  })

  it("llevar su RUT no basta: lo de una ficha que nadie sabe de quién es no se le junta, y tampoco se da por desaparecido", async () => {
    const talana = talanaWith({
      absences: [rawAbsence(3, 7, RUT, "2026-09-01", "2026-09-03", 3), rawAbsence(4, 99, RUT, "2026-09-07", "2026-09-08", 2)],
    })
    talana.people.push(rawPerson({ id: 7, rut: RUT }))
    talana.contracts.push(rawContract(7, 7, RUT, { activo: false, finiquitado: true }))
    const { current, former, items, unreadable, knows } = await read(talana)
    expect(current).toMatchObject([{ workerId: "w", personId: 1, contracts: [{ externalId: "con:1" }], absences: [] }])
    expect([[...former], [...unreadable].sort(), knows(7)]).toEqual([[], ["aus:3", "aus:4", "con:7"], true])
    expect(items).toMatchObject([
      { entity: "persona", reasonCode: "persona_desconocida", workerId: null, externalId: "per:99" },
      { entity: "persona", reasonCode: "rut_repetido", workerId: null, externalId: "per:7" },
    ])
    // Quien no está en el módulo sí se puede reconocer sólo por el RUT: no se le trae nada.
    talana.contracts = talana.contracts.map((contract) => ({ ...contract, activo: false }))
    expect((await read(talana)).items.map((item) => item.reasonCode)).toEqual(["persona_desconocida", "saldo_sin_contrato"])
  })

  it("quien ya se trasladó y no vino en la lista de personas no se da por ida: Talana sigue trayendo sus contratos", async () => {
    const talana = talanaWith()
    talana.people = []
    const { current, former, items, knows, counts } = await read(talana, { ...directory, workerIdByPerson: new Map([[1, "w"]]) })
    expect([current, [...former], knows(1)]).toEqual([[], [], true])
    expect(items).toMatchObject([{ entity: "persona", outcome: "rechazado", reasonCode: "persona_desconocida", workerId: "w", externalId: "per:1" }])
    expect(counts.contratos).toMatchObject({ received: 1, rejected: 1 })
  })
})

describe("qué informa", () => {
  it("cuenta y lista lo que entró, lo que cambió, lo que sigue igual y lo que ya no está", async () => {
    const talana = talanaWith({
      vacations: [rawVacation(1, 1, RUT, "2026-12-14", "2026-12-14", 1), rawVacation(2, 1, RUT, "2026-12-09", "2026-12-09", 1)],
      absences: [rawPermit(3, 1, RUT, "2026-12-10"), rawPermit(4, 1, RUT, "2026-12-11")],
    })
    talana.contracts.push(rawContract(2, 1, RUT, { activo: false, hasta: "2025-12-31" }))
    const { rows, ...first } = await plan(newcomer, talana)
    expect(listed({ rows, ...first })).toEqual([
      "persona creado", "contrato creado", "contrato creado", "vacaciones creado", "vacaciones creado", "ausencia creado", "ausencia creado", "saldo creado",
    ])
    expect(tally({ rows, ...first })).toEqual(["1000", "2000", "1000", "2000", "2000"])
    expect(rows.person).toMatchObject({ talanaPersonId: 1 })

    const state = { ...newcomer, ...rows, person: { ...rows.person!, updatedByUserId: "paula" } }
    const repeated = await plan(state, talana)
    expect([listed(repeated), tally(repeated)]).toEqual([[], ["0010", "0020", "0010", "0020", "0020"]])
    expect(repeated.rows).toEqual({ ...rows, person: state.person })

    talana.people = [rawPerson({ id: 1, rut: RUT, phone: "+56922223333" })]
    talana.contracts = [rawContract(1, 1, RUT, { cargo: "Supervisor" })]
    talana.vacations = [rawVacation(1, 1, RUT, "2026-12-14", "2026-12-15", 2)]
    talana.absences = [rawPermit(3, 1, RUT, "2026-12-10", { estado: "Rechazada", fechaAprobacion: "2026-12-11" })]
    talana.balances = [rawBalance(1, RUT, 10.0417, 0, "2026-12-15")]
    const changed = await plan(state, talana)
    expect(listed(changed)).toEqual([
      "persona actualizado mobile", "contrato actualizado", "contrato anulado", "vacaciones actualizado fechas dias",
      "ausencia actualizado estado", "vacaciones anulado", "ausencia anulado",
    ])
    expect(tally(changed)).toEqual(["0100", "0101", "0100", "0101", "0101"])
    // Lo último que se cambió ya no es lo que escribió Paula.
    expect(changed.rows.person).toMatchObject({ mobile: "+56922223333", updatedByUserId: null })
    expect(changed.rows.absences[2]).toMatchObject({ externalId: "aus:3", decidedAt: expect.stringContaining("2026-12-11") })
  })

  it("pasar a Chome a alguien que ya estaba es un cambio de su ficha; desde ahí sus ausencias sólo se comparan", async () => {
    const talana = talanaWith({ vacations: [rawVacation(1, 1, RUT, "2026-12-14", "2026-12-14", 1)] })
    const state = { ...newcomer, worksiteIsOpen: true, ...(await plan(newcomer, talana)).rows }
    const moved = await plan(state, talana)
    expect([listed(moved), tally(moved)]).toEqual([["persona actualizado pasa_a_chome"], ["0100", "0010", "0010", "0010", "0000"]])
    // Quien llega a una faena abierta se cuenta una vez, como nueva.
    expect(tally(await plan({ ...newcomer, worksiteIsOpen: true }, talana))[0]).toBe("1000")
    const compared = await plan({ ...state, ...moved.rows }, talana)
    expect([listed(compared), tally(compared)]).toEqual([[], ["0010", "0010", "0010", "0010", "0000"]])
  })

  it("lo que le falta a la ficha queda por resolver, con su motivo", async () => {
    const complete = ({ contract = {}, person = {}, progressive = 0 }: { contract?: object; person?: object; progressive?: number } = {}) =>
      Object.assign(new FakeTalana(), {
        people: [rawPerson({ id: 1, rut: RUT, ...person })], contracts: [rawContract(1, 1, RUT, { jefe: { rut: BOSS }, ...contract })],
        balances: [rawBalance(1, RUT, 10, progressive, TODAY)],
      })
    const todo = async (talana: FakeTalana, extra: Partial<PlanContext> = {}, state = newcomer) =>
      (await plan(state, talana, extra)).items.flatMap((item) => (item.outcome === "por_resolver" ? [item.reasonCode] : []))
    const stranger = { jefe: { rut: rutOf(91000009) } }
    expect(await todo(complete())).toEqual([])
    expect(await todo(complete({ contract: { jefe: null } }))).toEqual(["sin_jefatura"])
    expect(await todo(complete({ contract: stranger }))).toEqual(["jefatura_sin_contrato"])
    expect(await todo(complete({ person: { email: null } }))).toEqual(["sin_correo"])
    expect(await todo(complete(), { isCompanyEmail: () => true })).toEqual(["correo_empresa"])
    expect(await todo(complete({ contract: { hasta: "2026-12-31" } }))).toEqual(["indefinido_con_termino"])
    expect(await todo(complete({ contract: { hasta: "2026-12-31", tipoContratoDetails: { id: 2, nombre: "Plazo Fijo" } } }))).toEqual([])
    expect(await todo(complete({ progressive: 2 }))).toEqual(["progresivos_sin_anios_acreditados"])
    expect(await todo(complete({ progressive: 2, contract: { vacacionesReconocidoDesde: "2013-01-01" } }))).toEqual([])

    // Quien ya no tiene contrato no resuelve nada: ni se copia ni vale la que estaba.
    const former = new Set(["boss"])
    expect(await todo(complete(), { former })).toEqual(["jefatura_sin_contrato"])
    const known = { ...newcomer, ...(await plan(newcomer, complete())).rows }
    expect(known.person).toMatchObject({ managerWorkerId: "boss" })
    expect(await todo(complete(), { former }, known)).toEqual(["jefatura_sin_contrato"])
    // Talana nombra ahora a alguien que no se reconoce: se conserva la que estaba y se avisa, salvo que la haya puesto RR. HH.
    expect(await todo(complete({ contract: stranger }), {}, known)).toEqual(["jefatura_sin_contrato"])
    const chosen = { ...known, person: { ...known.person!, managerWorkerId: null, managerUserId: "u-boss" } }
    expect(await todo(complete({ contract: stranger }), {}, chosen)).toEqual([])
    expect((await plan(chosen, complete())).rows.person).toMatchObject({ managerWorkerId: null, managerUserId: "u-boss" })
    // La que puso RR. HH. también puede irse.
    const chosenLeft = { ...known, person: { ...known.person!, managerWorkerId: "other-boss" } }
    expect(await todo(complete(), { former: new Set(["other-boss"]) }, chosenLeft)).toEqual(["jefatura_sin_contrato"])
  })

  it("una ausencia cuyos días no calzan ni en hábiles ni en corridos se lista mientras siga así", async () => {
    const talana = talanaWith({ absences: [rawPermit(3, 1, RUT, "2026-12-10", { numeroDias: 4 })] })
    const first = await plan(newcomer, talana)
    for (const result of [first, await plan({ ...newcomer, ...first.rows }, talana)]) {
      expect(result.items.find((item) => item.reasonCode === "dias_distintos")?.detail).toEqual({ desde: "2026-12-10", hasta: "2026-12-10", chome: 1, talana: 4 })
    }
  })
})

describe("mientras sus ausencias siguen en Talana", () => {
  it("lo que vino ilegible no se da por borrado; lo que ya no está, sí", async () => {
    const talana = talanaWith({ vacations: [rawVacation(1, 1, RUT, "2026-12-07", "2026-12-07", 1), rawVacation(2, 1, RUT, "2026-12-09", "2026-12-09", 1)] })
    const state = { ...newcomer, ...(await plan(newcomer, talana)).rows }
    talana.vacations = [rawVacation(1, 1, RUT, "2026-12-07", "2026-12-07", 1, { numeroDias: null })]
    const { rows } = await plan(state, talana)
    expect(Object.fromEntries(rows.absences.map((row) => [row.externalId, row.status]))).toEqual({ "vac:1": "aprobada", "vac:2": "anulada" })
    // Si vuelve a aparecer, se repone.
    talana.vacations = [rawVacation(2, 1, RUT, "2026-12-09", "2026-12-09", 1)]
    const back = await plan({ ...state, ...rows }, talana)
    expect(back.rows.absences.find((row) => row.externalId === "vac:2")).toMatchObject({ status: "aprobada", cancelReason: null, cancelledAt: null })
    // Una que no dice de quién es tampoco se ha borrado: Talana la sigue trayendo.
    talana.vacations = [{ ...rawVacation(1, 1, RUT, "2026-12-07", "2026-12-07", 1), empleado: null }, rawVacation(2, 1, RUT, "2026-12-09", "2026-12-09", 1)]
    expect((await plan(state, talana)).rows.absences.map((row) => row.status)).toEqual(["aprobada", "aprobada"])
    // Si ni siquiera trae número, podría ser cualquiera: no se da por borrada ninguna.
    talana.vacations = [{ ...rawVacation(1, 1, RUT, "2026-12-07", "2026-12-07", 1), id: null }]
    expect((await plan(state, talana)).rows.absences.map((row) => row.status)).toEqual(["aprobada", "aprobada"])
  })

  it("al volver a mandar Talana se quita lo que se escribió en Chome y ya no calza; lo demás queda", async () => {
    const noted = chomeAbsence("a", "2026-12-10", {
      externalId: "aus:3", type: "permiso_con_goce", vacationBucket: null, legalKind: "otro", unit: "horas", startTime: "09:00", endTime: "11:00",
      businessDays: 0, sourceReason: "Trámite personal", comment: "Trámite", requestedAt: "2026-12-09T12:00:00Z",
    })
    const state = { ...newcomer, ...(await plan(newcomer, talanaWith())).rows, absences: [noted] }
    const reread = async (absence: ReturnType<typeof rawPermit>) => (await plan(state, talanaWith({ absences: [absence] }))).rows.absences
    const kept = { startTime: "09:00", endTime: "11:00", comment: "Trámite", requestedAt: "2026-12-09T12:00:00Z" }
    const same = await plan(state, talanaWith({ absences: [rawPermit(3, 1, RUT, "2026-12-10", { numeroDias: 0 })] }))
    expect(same.rows.absences).toMatchObject([{ ...kept, unit: "horas", status: "aprobada" }])
    expect(same.rows.absences[0]).not.toHaveProperty("decisionReason")
    expect([listed(same), tally(same)[4]]).toEqual([[], "0010"])
    expect(await reread(rawPermit(3, 1, RUT, "2026-12-10", { numeroDias: 0, estado: "Rechazada" })))
      .toMatchObject([{ ...kept, status: "rechazada", decisionReason: "Rechazada en Talana" }])
    expect(await reread(rawAbsence(3, 1, RUT, "2026-12-10", "2026-12-10", 1)))
      .toMatchObject([{ type: "licencia_medica", unit: "dias", startTime: null, endTime: null, comment: null, requestedAt: kept.requestedAt }])
  })

  it("un saldo más antiguo que el que ya se leyó no lo reemplaza", async () => {
    const state = { ...newcomer, ...(await plan(newcomer, talanaWith())).rows }
    const result = await plan(state, talanaWith({ balances: [rawBalance(1, RUT, 25, 0, "2026-12-01")] }))
    expect([result.rows.entries, listed(result), tally(result)[2]]).toEqual([state.entries, [], "0010"])
  })

  it("un saldo ilegible no es uno que falta: ni se avisa que no está ni se parte en cero, aunque alguien lo haya explicado", async () => {
    const talana = talanaWith({ balances: [rawBalance(1, RUT, 10, 0, TODAY, { error: "sin cálculo" })] })
    const result = await plan({ ...newcomer, worksiteIsOpen: true }, talana, { explainedWithoutBalance: new Set(["w"]) })
    expect(result.items.filter((item) => item.entity === "saldo")).toMatchObject([{ outcome: "rechazado", reasonCode: "dato_ilegible" }])
    expect(result.rows).toMatchObject({ person: { absencesSource: "talana" }, entries: [] })
  })

  it("lo que se anuló en Chome mientras la faena estuvo abierta y Talana todavía tiene vigente, vuelve a estarlo", async () => {
    const talana = talanaWith({ vacations: [rawVacation(1, 1, RUT, "2027-01-04", "2027-01-04", 1)] })
    const state = { ...newcomer, ...(await plan(newcomer, talana)).rows }
    Object.assign(state.absences[0]!, { status: "anulada", cancelReason: "Se arrepintió" })
    const returned = { workerId: "w", bucket: "normal", kind: "ajuste", days: 1, effectiveOn: TODAY, reason: "Devolución" }
    state.entries.push({ ...returned, id: "suya", absenceId: state.absences[0]!.id }, { ...returned, id: "de-otra", absenceId: "otra" })
    const { rows } = await plan(state, talana)
    expect(rows.absences).toMatchObject([{ status: "aprobada", cancelReason: null }])
    // La devolución deja de ser suya: si se anula otra vez, se devuelve otra vez.
    expect(rows.entries.filter((entry) => entry.kind === "ajuste")).toMatchObject([{ id: "suya", absenceId: null }, { id: "de-otra", absenceId: "otra" }])
  })

  it("un saldo que las vacaciones y el tiempo no explican es una diferencia; el resto no", async () => {
    const talana = talanaWith()
    const state = { ...newcomer, ...(await plan(newcomer, talana)).rows }
    // Un mes: 1,25 días. Entró un día 1, así que del 14 de diciembre al 14 de enero es un mes justo.
    talana.balances = [rawBalance(1, RUT, 11.25, 0, "2027-01-14")]
    expect((await plan(state, talana)).balance).toBe("equal")
    talana.vacations = [rawVacation(1, 1, RUT, "2027-02-01", "2027-02-02", 2)]
    talana.balances = [rawBalance(1, RUT, 9.25, 0, "2027-01-14")]
    expect((await plan(state, talana)).balance).toBe("equal")
    talana.balances = [rawBalance(1, RUT, 12.25, 0, "2027-01-14")]
    const different = await plan(state, talana)
    expect(different.items.find((item) => item.reasonCode === "saldo_distinto")?.detail).toMatchObject({ diferencia: { normal: 3, progresivo: 0 } })
    // Y se copia igual: mientras no se abra la faena, manda Talana.
    expect(different.rows.entries.find((entry) => entry.bucket === "normal")).toMatchObject({ days: 12.25, effectiveOn: "2027-01-14" })
  })

  it("esa diferencia sigue en la lista hasta que alguien la explique, aunque hoy no haya con qué volver a sacarla", async () => {
    const talana = talanaWith({ balances: [rawBalance(1, RUT, 13, 0, TODAY)] })
    const state = { ...newcomer, ...(await plan(newcomer, talanaWith())).rows }
    const { items, rows } = await plan(state, talana)
    const pending = items.find((item) => item.reasonCode === "saldo_distinto")!
    const unexplained = new Map([["w", pending]])
    const withoutBalance = await plan({ ...state, ...rows }, talanaWith({ balances: [] }), { unexplained })
    expect(reasons(withoutBalance)).toEqual(["saldo_ausente", "saldo_distinto"])
    // Tampoco se pierde si lo trasladan a una faena abierta, donde los dos saldos ya calzan.
    const moved = { ...state, ...rows, worksiteIsOpen: true, person: { ...rows.person!, absencesSource: "chome" } }
    const inOpenWorksite = await plan(moved, talana, { unexplained })
    expect([inOpenWorksite.items, inOpenWorksite.balance]).toEqual([expect.arrayContaining([pending]), "different"])
    expect((await plan(moved, talana)).balance).toBe("equal")
  })

  it("si la faena se devuelve a Talana, lo que se ajustó en Chome no se cuenta dos veces: rige el saldo de allá", async () => {
    const state = await inChome()
    state.entries.push(
      { id: "aj", workerId: "w", bucket: "normal", kind: "ajuste", days: 3, effectiveOn: TODAY, reason: "Días que se le debían" },
      { id: "prog", workerId: "w", bucket: "progresivo", kind: "progresivo_anual", days: 1, effectiveOn: TODAY },
      { id: "prog-despues", workerId: "w", bucket: "progresivo", kind: "progresivo_anual", days: 1, effectiveOn: addDaysToPlainDate(TODAY, 1) },
    )
    const returned = { ...state, worksiteIsOpen: false, person: { ...state.person!, absencesSource: "talana", absencesSwitchedAt: null } }
    const { rows, items } = await plan(returned, talanaWith())
    expect(chomeBalance(rows, TODAY)!.normal).toBe(10)
    // Los progresivos que ya vienen en ese saldo se quitan; el que se abonó después, no.
    expect(rows.entries.map((entry) => entry.id).filter((id) => id!.startsWith("prog"))).toEqual(["prog-despues"])
    expect(items.find((item) => item.reasonCode === "saldo_distinto")?.detail).toMatchObject({ diferencia: { normal: -3, progresivo: 0 } })
    expect((await plan({ ...returned, ...rows }, talanaWith())).balance).toBe("equal")
  })

  it("un contrato que Talana deja de traer deja de estar vigente", async () => {
    const state = { ...newcomer, ...(await plan(newcomer, talanaWith())).rows }
    const { rows } = await plan(state, Object.assign(talanaWith(), { contracts: [rawContract(2, 1, RUT)] }))
    expect(rows.contracts).toMatchObject([
      { externalId: "con:1", status: "terminado", missingSince: expect.any(String) }, { externalId: "con:2", status: "vigente" },
    ])
    // Si vino ilegible, sigue como estaba. Y uno con finiquito lo conserva.
    const unreadable = Object.assign(talanaWith(), { contracts: [rawContract(1, 1, RUT, { activo: "?" }), rawContract(2, 1, RUT)] })
    expect((await plan(state, unreadable)).rows.contracts[0]).toMatchObject({ externalId: "con:1", status: "vigente" })
    state.contracts[0]!.status = "finiquitado"
    expect((await plan(state, Object.assign(talanaWith(), { contracts: [rawContract(2, 1, RUT)] }))).rows.contracts[0]).toMatchObject({ status: "finiquitado" })
  })

  it("los días progresivos de un aniversario no aparecen como diferencia", async () => {
    // Trece años cumplidos el 1 de febrero de 2027: el primero de los progresivos.
    const contracts = [rawContract(1, 1, RUT, { vacacionesReconocidoDesde: "2014-02-01" })]
    const talana = Object.assign(talanaWith(), { contracts })
    const state = { ...newcomer, ...(await plan(newcomer, talana)).rows }
    talana.balances = [rawBalance(1, RUT, 12.5, 1, "2027-02-14")]
    expect((await plan(state, talana)).balance).toBe("equal")
    // Ya abonado en Chome, tampoco: es el mismo día.
    const open = { ...state, worksiteIsOpen: true, person: { ...state.person!, absencesSource: "chome" } }
    open.entries.push({ id: "prog", workerId: "w", bucket: "progresivo", kind: "progresivo_anual", days: 1, effectiveOn: "2027-02-01" })
    expect((await plan(open, talana)).balance).toBe("equal")
  })

  it("corregir la antigüedad en Chome no hace distinto el saldo ningún día: Talana sigue contando con la suya", async () => {
    const talana = talanaWith()
    const state = { ...newcomer, ...(await plan(newcomer, talana)).rows }
    state.person!.seniorityOn = "2022-02-17"
    for (let day = 1; day <= 95; day++) {
      const asOf = addDaysToPlainDate(TODAY, day)
      talana.balances = [rawBalance(1, RUT, 10 + accruedVacationDays({ since: "2022-02-01", from: TODAY, to: asOf }), 0, asOf)]
      expect([asOf, (await plan(state, talana)).balance]).toEqual([asOf, "equal"])
    }
  })

  it("los progresivos de quien ya pide en Chome van con la antigüedad de su ficha: si Talana cuenta otros, se avisa", async () => {
    const talana = talanaWith()
    const state = await inChome(talana)
    // Trece años cumplidos el 1 de febrero de 2027. Para Talana entró en 2022.
    state.person!.seniorityOn = "2014-02-01"
    talana.balances = [rawBalance(1, RUT, 12.5, 0, "2027-02-14")]
    const difference = async (from: PersonState) => (await plan(from, talana)).items.find((item) => item.reasonCode === "saldo_distinto")?.detail.diferencia
    expect(await difference(state)).toEqual({ normal: 0, progresivo: -1 })
    // Mientras manda Talana se le abonan los de allá: no hay diferencia.
    const inTalana = { ...newcomer, ...(await plan(newcomer, talanaWith())).rows }
    inTalana.person!.seniorityOn = "2014-02-01"
    expect(await difference(inTalana)).toBeUndefined()
  })

  it("a quien lleva años y Talana no le trae saldo no se le inventa uno: pasa a la faena abierta cuando alguien lo explica", async () => {
    const talana = talanaWith({ balances: [] })
    const arrived = { ...newcomer, worksiteIsOpen: true }
    const waiting = await plan(arrived, talana)
    expect(reasons(waiting)).toEqual(["saldo_ausente"])
    expect(waiting.rows).toMatchObject({ person: { absencesSource: "talana" }, entries: [] })

    const explained = await plan(arrived, talana, { explainedWithoutBalance: new Set(["w"]) })
    expect(explained.rows).toMatchObject({ person: { absencesSource: "chome" }, entries: [{ days: 0, effectiveOn: "2022-02-01" }, { days: 0 }] })
    // Recién contratada, es normal que todavía no tenga.
    talana.contracts = [rawContract(1, 1, RUT, { fechaContratacion: "2026-12-01", desde: "2026-12-01" })]
    const hired = await plan(arrived, talana)
    expect(reasons(hired)).toEqual([])
    expect(hired.rows).toMatchObject({ person: { absencesSource: "chome" }, entries: [{ days: 0, effectiveOn: "2026-12-01" }, { days: 0 }] })
    // Normal es hasta los 60 días.
    for (const [days, expected] of [[60, []], [61, ["saldo_ausente"]]] as const) {
      const hiredOn = addDaysToPlainDate(TODAY, -days)
      talana.contracts = [rawContract(1, 1, RUT, { fechaContratacion: hiredOn, desde: hiredOn })]
      expect(reasons(await plan(arrived, talana))).toEqual(expected)
    }
    // Si le reconocen los años de antes, ya tendría que tenerlo.
    talana.contracts = [rawContract(1, 1, RUT, { fechaContratacion: "2026-12-01", desde: "2026-12-01", vacacionesReconocidoDesde: "2019-03-01" })]
    const recognized = await plan(arrived, talana)
    expect([reasons(recognized), recognized.rows.entries]).toEqual([["saldo_ausente"], []])
  })

  it("quien usó más progresivos de los que tiene queda por resolver", async () => {
    const result = await plan(newcomer, talanaWith({ balances: [rawBalance(1, RUT, 12, -3, TODAY)] }))
    expect(result.items.filter((item) => item.entity === "saldo" && item.outcome === "por_resolver"))
      .toMatchObject([{ reasonCode: "progresivos_en_contra", detail: { normal: 12, progresivo: -3 } }])
  })
})

describe("cuando sus ausencias ya están en Chome", () => {
  it("la mañana y la tarde de un mismo día se confirman cada una con la suya", async () => {
    const state = await inChome()
    const half = { type: "permiso_con_goce", legalKind: "otro", vacationBucket: null, unit: "medio_dia", businessDays: 0.5 }
    state.absences.push(chomeAbsence("tarde", "2026-12-16", { ...half, halfDayPart: "tarde" }), chomeAbsence("manana", "2026-12-16", { ...half, halfDayPart: "manana" }))
    state.outbox.push(send("tarde"), send("manana"))
    const talana = talanaWith({
      absences: [rawPermit(7, 1, RUT, "2026-12-16", { mediosDias: true, jornada: "M" }), rawPermit(8, 1, RUT, "2026-12-16", { mediosDias: true, jornada: "T" })],
    })
    const result = await plan(state, talana)
    expect(Object.fromEntries(result.rows.absences.map((row) => [row.id, row.externalId]))).toEqual({ manana: "aus:7", tarde: "aus:8" })
    expect(result.confirmed).toBe(2)
    expect(reasons(result)).toEqual([])
    // Con una sola allá, la otra sigue faltando.
    const one = talanaWith({ absences: talana.absences.slice(0, 1) })
    const pending = await plan(state, one)
    expect(statuses(pending)).toEqual({ "out-crear-manana": "confirmado", "out-crear-tarde": "pendiente" })
    expect(statuses(await plan({ ...state, ...pending.rows }, one))).toEqual({ "out-crear-manana": "confirmado", "out-crear-tarde": "pendiente" })
  })

  it("lo que RR. HH. anotó allá por el día completo queda anotado, y la diferencia se lista", async () => {
    const state = await inChome()
    state.absences.push(chomeAbsence("a", "2026-12-16", { unit: "medio_dia", halfDayPart: "tarde", businessDays: 0.5 }))
    state.outbox.push(send("a"))
    const result = await plan(state, talanaWith({ vacations: [rawVacation(5, 1, RUT, "2026-12-16", "2026-12-16", 1)] }))
    expect(statuses(result)).toEqual({ "out-crear-a": "confirmado" })
    expect(result.items).toMatchObject([{ outcome: "por_resolver" }, { reasonCode: "distinta_en_talana", detail: { campos: ["dias"] } }, { reasonCode: "saldo_distinto" }])
  })

  it("si RR. HH. le cambió las fechas en Talana en vez de anularla y anotar otra, cierra los dos envíos", async () => {
    const state = await inChome(talanaWith({ vacations: [rawVacation(5, 1, RUT, "2027-01-04", "2027-01-04", 1)] }))
    // Lo que hace Chome al cambiar las fechas: anula, devuelve el día que el saldo inicial ya traía descontado, y crea otra.
    Object.assign(state.absences[0]!, { status: "anulada" })
    state.entries.push({ id: "aj", workerId: "w", bucket: "normal", kind: "ajuste", days: 1, effectiveOn: TODAY, reason: "Cambio de fechas" })
    state.absences.push(chomeAbsence("nueva", "2027-01-11", { replacesAbsenceId: state.absences[0]!.id }))
    state.outbox.push(send(state.absences[0]!.id!, { operation: "anular", externalId: "vac:5" }), send("nueva"))
    const moved = rawVacation(5, 1, RUT, "2027-01-11", "2027-01-11", 1)
    const result = await plan(state, talanaWith({ vacations: [moved] }))
    expect(result.rows.outbox.map((row) => row.status)).toEqual(["confirmado", "confirmado"])
    expect(result.rows.absences).toMatchObject([{ status: "anulada", externalId: null, source: "chome" }, { id: "nueva", externalId: "vac:5" }])
    expect(reasons(result)).toEqual([])

    // Otra que falta anular sigue faltando.
    const other = { absence: chomeAbsence("otra", "2027-02-01", { status: "anulada", externalId: "vac:6" }), send: send("otra", { operation: "anular", externalId: "vac:6" }) }
    const both = await plan({ ...state, absences: [other.absence, ...state.absences], outbox: [other.send, ...state.outbox] }, talanaWith({
      vacations: [moved, rawVacation(6, 1, RUT, "2027-02-01", "2027-02-01", 1)],
    }))
    expect([both.rows.outbox.map((row) => row.status), both.confirmed]).toEqual([["pendiente", "confirmado", "confirmado"], 2])
    // Y si la anterior se había borrado allá, no hay ninguna anulación que cerrar.
    const erased = await plan({ ...state, outbox: [send("nueva")] }, talanaWith({ vacations: [moved] }))
    expect([statuses(erased), erased.confirmed]).toEqual([{ "out-crear-nueva": "confirmado" }, 1])
  })

  it("una anulación se confirma cuando Talana deja de traerla; si se dio por hecha y sigue allá, vuelve a la lista", async () => {
    const vacation = rawVacation(5, 1, RUT, "2027-01-04", "2027-01-04", 1)
    const state = await inChome(talanaWith({ vacations: [vacation] }))
    const { id } = Object.assign(state.absences[0]!, { status: "anulada" })
    const after = async (extra: Partial<OutboxRow>, talana: FakeTalana) =>
      (await plan({ ...state, outbox: [send(id!, { operation: "anular", externalId: "vac:5", ...extra })] }, talana)).rows.outbox[0]
    const done = (handledAt: string) => ({ status: "manual", handledAt })
    const [gone, still] = [talanaWith(), talanaWith({ vacations: [vacation] })]
    expect(await after({}, gone)).toMatchObject({ status: "confirmado", externalId: "vac:5" })
    expect(await after({}, still)).toEqual(send(id!, { operation: "anular", externalId: "vac:5" }))
    expect(await after(done(`${TODAY}T12:00:00Z`), still)).toMatchObject({ status: "manual" })
    expect(await after(done("2026-12-13T12:00:00Z"), still)).toMatchObject({ status: "pendiente", lastError: "Se dio por anulada y sigue en Talana." })
    // Ilegible no es borrada, ni es que siga.
    expect(await after(done("2026-12-13T12:00:00Z"), talanaWith({ vacations: [{ ...vacation, numeroDias: null }] }))).toMatchObject({ status: "manual" })
  })

  it("lo que se dio por anotado y no aparece vuelve a la lista al día siguiente, no el mismo día", async () => {
    const state = await inChome()
    state.absences.push(chomeAbsence("a", "2026-12-16"), chomeAbsence("b", "2026-12-17"))
    // Las 23:30 del 13 en Chile ya son el 14 en UTC.
    state.outbox.push(send("a", { status: "manual", handledAt: "2026-12-14T09:00:00-03:00" }), send("b", { status: "manual", handledAt: "2026-12-14T02:30:00Z" }))
    const result = await plan(state, talanaWith())
    expect(statuses(result)).toEqual({ "out-crear-a": "manual", "out-crear-b": "pendiente" })
    expect(result.rows.outbox[1]).toMatchObject({ status: "pendiente", lastError: "Se dio por anotada y no aparece en Talana." })
    // Con algo suyo ilegible no se puede decir que falte.
    const unreadable = talanaWith({ vacations: [rawVacation(9, 1, RUT, "?", "2026-12-17", 1)] })
    expect(statuses(await plan(state, unreadable))).toEqual({ "out-crear-a": "manual", "out-crear-b": "manual" })
    const unknown = talanaWith({ absences: [rawPermit(9, 1, RUT, "2026-12-17", { estado: "En revisión" })] })
    expect(statuses(await plan(state, unknown))).toEqual({ "out-crear-a": "manual", "out-crear-b": "manual" })
  })

  it("anulada en Chome después de darla por anotada: si nunca llegó, no queda nada que hacer; si llegó, falta anularla", async () => {
    const state = await inChome()
    state.absences.push(chomeAbsence("a", "2026-12-16", { status: "anulada" }))
    state.outbox.push(send("a", { status: "manual", handledAt: "2026-12-11T12:00:00Z" }), send("a", { operation: "anular" }))
    expect(statuses(await plan(state, talanaWith()))).toEqual({ "out-crear-a": "descartado", "out-anular-a": "confirmado" })
    const arrived = await plan(state, talanaWith({ vacations: [rawVacation(5, 1, RUT, "2026-12-16", "2026-12-16", 1)] }))
    expect(statuses(arrived)).toEqual({ "out-crear-a": "confirmado", "out-anular-a": "pendiente" })
    // Está en la lista de lo que falta anotar: no se repite como diferencia.
    expect(reasons(arrived)).toEqual([])
    // Hoy todavía puede no verse.
    state.outbox[0]!.handledAt = `${TODAY}T12:00:00Z`
    expect(statuses(await plan(state, talanaWith()))).toEqual({ "out-crear-a": "manual", "out-anular-a": "pendiente" })
  })

  it("no le cambia ninguna ausencia: lo que está en un solo lado o es distinto se lista, y el saldo no lo cuenta otra vez", async () => {
    const talana = talanaWith({
      vacations: [rawVacation(1, 1, RUT, "2027-01-04", "2027-01-04", 1), rawVacation(2, 1, RUT, "2027-01-05", "2027-01-05", 1)],
    })
    const state = await inChome(talana)
    talana.vacations = [
      rawVacation(2, 1, RUT, "2027-01-05", "2027-01-06", 2), rawVacation(3, 1, RUT, "2027-02-01", "2027-02-05", 5, { fechaAprobacion: `${TODAY}T10:00:00-03:00` }),
    ]
    // Volvió un día, y se descontaron uno y cinco más.
    talana.balances = [rawBalance(1, RUT, 10 + 1 - 1 - 5, 0, TODAY)]
    const result = await plan(state, talana)
    expect(result.rows.absences).toEqual(state.absences)
    expect(result.rows.entries).toEqual(state.entries)
    expect(reasons(result)).toEqual(["solo_en_chome", "distinta_en_talana", "solo_en_talana"])
    expect(result.balance).toBe("equal")
  })

  it("una rechazada en Talana es como si no estuviera, una ilegible no falta, y los días de un permiso no se comparan", async () => {
    const permit = (extra = {}) => talanaWith({ absences: [rawPermit(3, 1, RUT, "2026-12-16", extra)] })
    const state = await inChome(permit())
    expect(reasons(await plan(state, permit({ estado: "Rechazada" })))).toEqual(["solo_en_chome"])
    expect(reasons(await plan(state, permit({ fechaDesde: "?" })))).toEqual([])
    expect(reasons(await plan(state, permit({ numeroDias: 4 })))).toEqual([])
    // Los de unas vacaciones sí: descuentan del saldo.
    const vacation = (days: number) => talanaWith({ vacations: [rawVacation(4, 1, RUT, "2026-12-16", "2026-12-17", days)] })
    expect((await plan(await inChome(vacation(2)), vacation(1))).items.find((item) => item.reasonCode === "distinta_en_talana")?.detail).toMatchObject({ campos: ["dias"] })
  })

  it("anulada en Chome y todavía en Talana: se lista sólo si nadie tiene pendiente anularla allá", async () => {
    const talana = talanaWith({ vacations: [rawVacation(5, 1, RUT, "2027-01-04", "2027-01-04", 1)] })
    const state = await inChome(talana)
    const { id } = Object.assign(state.absences[0]!, { status: "anulada" })
    state.absences.push(chomeAbsence("otra", "2027-02-01"))
    const cancel = (status: string) => ({ ...state, outbox: [send("otra"), send(id!, { operation: "anular", externalId: "vac:5", status })] })
    expect(reasons(await plan(cancel("pendiente"), talana))).toEqual([])
    expect(reasons(await plan(cancel("confirmado"), talana))).toEqual(["solo_en_talana"])
  })

  it("una que no se entendía al abrir la faena ya venía descontada en el saldo inicial", async () => {
    const vacation = (extra = {}) => rawVacation(3, 1, RUT, "2027-02-01", "2027-02-05", 5, extra)
    const state = await inChome(talanaWith({ vacations: [vacation({ tipoVacaciones: "otras" })] }))
    const result = await plan(state, talanaWith({ vacations: [vacation()] }))
    expect(reasons(result)).toEqual(["solo_en_talana"])
    expect(result.balance).toBe("equal")
  })

  it("con el finiquito hecho ya no falta anotar nada; el finiquito de un contrato anterior no cuenta", async () => {
    const state = await inChome()
    state.absences.push(chomeAbsence("a", "2026-12-16"))
    state.outbox.push(send("a"))
    const before = rawContract(1, 1, RUT, { activo: false, finiquitado: true, desde: "2022-02-01" })
    const last = (finiquitado: boolean) => rawContract(2, 1, RUT, { activo: false, finiquitado, desde: "2025-03-01", hasta: TODAY })
    const leaves = (...contracts: ReturnType<typeof rawContract>[]) => Object.assign(talanaWith(), { contracts })
    // El orden en que llegan no dice cuál es el último.
    expect(statuses(await plan(state, leaves(last(false), before)))).toEqual({ "out-crear-a": "pendiente" })
    expect(statuses(await plan(state, leaves(last(true), before)))).toEqual({ "out-crear-a": "descartado" })
    const arrived = Object.assign(leaves(last(true), before), { vacations: [rawVacation(5, 1, RUT, "2026-12-16", "2026-12-16", 1)] })
    expect(statuses(await plan(state, arrived))).toEqual({ "out-crear-a": "confirmado" })
  })

  describe("si la contratan de nuevo", () => {
    const today = "2027-06-14"
    const old = rawVacation(1, 1, RUT, "2027-01-04", "2027-01-04", 1)
    /** Su contrato terminó en marzo, sin finiquito, y el 1 de junio empezó otro. */
    const returns = (change: Parameters<typeof talanaWith>[0] = {}, contract = {}) =>
      Object.assign(talanaWith({ vacations: [old], balances: [rawBalance(1, RUT, 0.5417, 0, today)], ...change }), {
        contracts: [
          rawContract(1, 1, RUT, { activo: false, hasta: "2027-03-31" }), rawContract(2, 1, RUT, { fechaContratacion: "2027-06-01", desde: "2027-06-01", ...contract }),
        ],
      })
    async function before() {
      const state = await inChome(talanaWith({ vacations: [old] }))
      state.entries.push({ id: "aj", workerId: "w", bucket: "normal", kind: "ajuste", days: 3, effectiveOn: TODAY, reason: "Días que se le debían" })
      return state
    }

    it("en Chome parte en cero con el contrato nuevo, y se le descuenta lo que ya pidió para ese contrato", async () => {
      const state = await before()
      state.person!.absencesSwitchedByUserId = "paula"
      state.absences.push(chomeAbsence("aprobada", "2027-07-05"), chomeAbsence("pedida", "2027-07-06", { status: "solicitada" }))
      state.outbox.push(send("aprobada"))
      const result = await plan(state, returns(), { today })
      // Ya pedía en Chome: quién y cuándo la pasó no cambia.
      expect(result.rows.person).toMatchObject({ absencesSource: "chome", absencesSwitchedByUserId: "paula", seniorityOn: "2027-06-01" })
      expect(result.counts.saldos).toEqual({ created: 0, updated: 1, unchanged: 0, voided: 0 })
      // Rige desde el mismo día en que empieza.
      expect((await plan(state, returns(), { today: "2027-06-01" })).rows.entries).toMatchObject(result.rows.entries.map(({ days, effectiveOn }) => ({ days, effectiveOn })))
      expect(result.rows.entries).toMatchObject([
        { bucket: "normal", kind: "apertura", days: 0, effectiveOn: "2027-06-01", reason: "Contrato nuevo" }, { bucket: "progresivo", kind: "apertura", days: 0 },
      ])
      expect(result.rows.absences).toMatchObject([
        { externalId: "vac:1", status: "aprobada", inOpening: true }, { id: "aprobada", inOpening: false }, { id: "pedida", status: "solicitada" },
      ])
      expect(statuses(result)).toEqual({ "out-crear-aprobada": "pendiente" })
      expect(chomeBalance(result.rows, today)!.normal).toBeCloseTo(0.5417 - 1, 2)
      expect(result.items).toContainEqual(expect.objectContaining({ reasonCode: "vuelve_a_entrar", detail: { desde: "2027-06-01", hasta: null } }))
      // Anotada en Talana, los dos saldos son iguales. Y la segunda vez ya no vuelve a entrar.
      const noted = returns({ vacations: [old, rawVacation(2, 1, RUT, "2027-07-05", "2027-07-05", 1)], balances: [rawBalance(1, RUT, 0.5417 - 1, 0, today)] })
      const next = await plan({ ...state, ...result.rows }, noted, { today })
      expect([next.balance, next.rows.entries, reasons(next)]).toEqual(["equal", result.rows.entries, []])
      expect(next.items.some((item) => item.reasonCode === "vuelve_a_entrar")).toBe(false)
    })

    it("le rige la antigüedad del contrato nuevo aunque RR. HH. haya corregido la del anterior; lo demás que corrigió queda", async () => {
      const state = await before()
      Object.assign(state.person!, { seniorityOn: "2019-05-01", priorYears: 8 })
      const { rows, items } = await plan(state, returns(), { today })
      expect(rows.person).toMatchObject({ seniorityOn: "2027-06-01", priorYears: 8 })
      expect(items.filter((item) => item.outcome === "conflicto")).toEqual([])
      // La que corrija para este contrato sí queda.
      rows.person!.seniorityOn = "2022-02-01"
      expect((await plan({ ...state, ...rows }, returns(), { today })).rows.person).toMatchObject({ seniorityOn: "2022-02-01" })
    })

    it("en una faena que sigue en Talana vuelve a leerse de allá, salvo que le quede algo por resolver o por anotar", async () => {
      const state = { ...await before(), worksiteIsOpen: false }
      const result = await plan(state, returns(), { today })
      expect(result.rows.person).toMatchObject({ absencesSource: "talana", absencesSwitchedAt: null })
      expect(result.rows.entries).toMatchObject([{ kind: "apertura", days: 0.5417, effectiveOn: today, reason: null }, { days: 0 }])
      state.absences.push(chomeAbsence("pedida", "2027-07-06", { status: "solicitada" }))
      expect((await plan(state, returns(), { today })).rows.person).toMatchObject({ absencesSource: "chome" })
    })

    it("lo que el finiquito dejó sin anotar vuelve a hacer falta si es de fechas del contrato nuevo", async () => {
      const state = await before()
      const settled = { status: "descartado", handledAt: "2027-04-02T10:00:00Z" }
      state.absences.push(
        chomeAbsence("de-antes", "2027-02-01"), chomeAbsence("aprobada", "2027-07-05"), chomeAbsence("nunca-llego", "2027-07-06", { status: "anulada" }),
        chomeAbsence("anulada", "2027-07-07", { status: "anulada", externalId: "vac:9" }), chomeAbsence("primer-dia", "2027-06-01"),
      )
      state.outbox.push(
        send("de-antes", settled), send("aprobada", settled), send("nunca-llego", settled), send("anulada", { ...settled, operation: "anular", externalId: "vac:9" }),
        send("primer-dia", settled), send("nunca-llego", { ...settled, operation: "anular" }),
      )
      const talana = returns({ vacations: [old, rawVacation(9, 1, RUT, "2027-07-07", "2027-07-07", 1)] })
      // También si su faena no está abierta y ya habían vuelto a leerse de Talana, que no sabe de ellas.
      const returned: PersonState = { ...state, worksiteIsOpen: false, person: { ...state.person!, absencesSource: "talana", absencesSwitchedAt: null } }
      for (const known of [state, returned]) {
        const result = await plan(known, talana, { today })
        expect(statuses(result)).toEqual({
          "out-crear-de-antes": "descartado", "out-crear-aprobada": "pendiente", "out-crear-nunca-llego": "descartado", "out-anular-anulada": "pendiente",
          "out-crear-primer-dia": "pendiente", "out-anular-nunca-llego": "descartado",
        })
        expect(result.rows.outbox[1]).toMatchObject({ handledAt: null })
        expect(result.rows.person).toMatchObject({ absencesSource: "chome", absencesSwitchedAt: expect.any(String) })
        expect(chomeBalance(result.rows, today)!.normal).toBeCloseTo(0.5417 - 2, 2)
      }
    })

    it("lo del contrato anterior que falta en un lado se lista, y no hace distinto el saldo del nuevo", async () => {
      const state = await before()
      const { rows } = await plan(state, returns(), { today })
      for (const entry of rows.entries) entry.updatedAt = `${today} 10:00:00+00`
      const deleted = await plan({ ...state, ...rows }, returns({ vacations: [] }), { today })
      expect([reasons(deleted), deleted.balance]).toEqual([["solo_en_chome"], "equal"])
      const added = await plan({ ...state, ...rows }, returns({ vacations: [old, rawVacation(2, 1, RUT, "2027-02-01", "2027-02-02", 2)] }), { today })
      expect([reasons(added), added.balance]).toEqual([["solo_en_talana"], "equal"])
      // Una del contrato nuevo sí se cuenta, aunque la hayan aprobado antes de que Chome partiera en cero.
      const [ofNew, balances] = [rawVacation(3, 1, RUT, "2027-07-05", "2027-07-05", 1), [rawBalance(1, RUT, 0.5417 - 1, 0, today)]]
      const counted = await plan({ ...state, ...rows }, returns({ vacations: [old, ofNew], balances }), { today })
      expect([reasons(counted), counted.balance]).toEqual([["solo_en_talana"], "equal"])
    })

    describe("y el contrato nuevo se anota después de leer el saldo", () => {
      const noted = "2026-12-20"
      const ended = rawContract(1, 1, RUT, { activo: false, hasta: "2026-11-30" })
      const next = rawContract(2, 1, RUT, { fechaContratacion: "2026-12-01", desde: "2026-12-01" })
      const late = (...contracts: ReturnType<typeof rawContract>[]) =>
        Object.assign(talanaWith({ balances: [rawBalance(1, RUT, 0.7917, 0, noted)] }), { contracts })
      const comesBack = (result: PersonPlan) => result.items.some((item) => item.reasonCode === "vuelve_a_entrar")

      it("también le rige el saldo del contrato nuevo, una sola vez", async () => {
        for (const state of [await inChome(), { ...newcomer, ...(await plan(newcomer, talanaWith())).rows }]) {
          const result = await plan(state, late(ended, next), { today: noted })
          expect([comesBack(result), reasons(result)]).toEqual([true, []])
          expect(chomeBalance(result.rows, noted)!.normal).toBeCloseTo(0.7917, 2)
          const repeated = await plan({ ...state, ...result.rows }, late(ended, next), { today: noted })
          expect([comesBack(repeated), repeated.rows.entries, reasons(repeated)]).toEqual([false, result.rows.entries, []])
        }
      })

      it("si primero se anota el nuevo y después se cierra el anterior, cuenta desde que se cierra", async () => {
        const state = await inChome()
        state.person!.seniorityOn = "2019-05-01"
        const both = await plan(state, late(rawContract(1, 1, RUT), next), { today: noted })
        expect([comesBack(both), both.rows.entries]).toEqual([false, state.entries])
        const closed = await plan({ ...state, ...both.rows }, late(ended, next), { today: noted })
        expect([comesBack(closed), closed.rows.person!.seniorityOn]).toEqual([true, "2026-12-01"])
      })

      it("si primero se cierra el anterior y otro día se anota el nuevo, también", async () => {
        const state = await inChome()
        const closed = await plan(state, late(ended), { today: "2026-12-16" })
        expect(closed.rows.contracts).toMatchObject([{ status: "terminado" }])
        expect(comesBack(await plan({ ...state, ...closed.rows }, late(ended, next), { today: noted }))).toBe(true)
      })

      it("del contrato anterior tienen que haber terminado todas sus filas; los de más atrás no cuentan", async () => {
        const annex = (extra = {}) => rawContract(3, 1, RUT, { documentoEsContratoOAnexo: "anexo", desde: "2024-01-01", ...extra })
        // Uno de 2018 que nadie cerró con fecha, y el anterior con un anexo.
        const oldest = rawContract(9, 1, RUT, { fechaContratacion: "2018-01-01", desde: "2018-01-01", activo: false })
        const main = rawContract(1, 1, RUT, { activo: false, hasta: "2023-12-31" })
        const state = await inChome(Object.assign(talanaWith(), { contracts: [oldest, main, annex()] }))
        const closed = late(oldest, main, annex({ activo: false, hasta: "2026-11-30" }), next)
        expect(comesBack(await plan(state, closed, { today: noted }))).toBe(true)
        const both = await plan(state, late(oldest, main, annex(), next), { today: noted })
        expect(comesBack(both)).toBe(false)
        expect(comesBack(await plan({ ...state, ...both.rows }, closed, { today: noted }))).toBe(true)
      })

      it.each([
        ["le corrigieron la fecha al mismo contrato", [rawContract(1, 1, RUT, { fechaContratacion: "2026-12-01", desde: "2026-12-01" })]],
        ["lo borraron y lo hicieron de nuevo", [next]],
        ["es un anexo", [rawContract(1, 1, RUT, { activo: false, hasta: "2026-11-30" }), rawContract(2, 1, RUT, { desde: "2026-12-01", documentoEsContratoOAnexo: "anexo" })]],
        ["el anterior no dice cuándo terminó", [rawContract(1, 1, RUT, { activo: false }), next]],
        ["el anterior terminó el mismo día en que empieza el nuevo", [rawContract(1, 1, RUT, { activo: false, hasta: "2026-12-01" }), next]],
        ["el anterior terminó después de que empezara el nuevo", [rawContract(1, 1, RUT, { activo: false, hasta: "2026-12-10" }), next]],
      ])("no es volver a entrar si %s", async (_name, contracts) => {
        const state = await inChome()
        const result = await plan(state, late(...contracts), { today: noted })
        expect([comesBack(result), result.rows.entries]).toEqual([false, state.entries])
      })
    })

    it("no es volver a entrar si le reconocen la antigüedad, si todavía no empieza o si sólo le corrigieron la fecha", async () => {
      const state = await before()
      expect((await plan(state, returns({}, { vacacionesReconocidoDesde: "2022-02-01" }), { today })).rows.entries).toEqual(state.entries)
      expect((await plan(state, returns(), { today: "2027-05-20" })).rows.entries).toEqual(state.entries)
      const corrected = returns()
      corrected.contracts = corrected.contracts.slice(1)
      expect((await plan(state, corrected, { today })).rows.entries).toEqual(state.entries)
      // Un anexo de ese mismo contrato, ya terminado, no es un contrato anterior.
      corrected.contracts.push(rawContract(3, 1, RUT, { fechaContratacion: "2027-06-01", desde: "2027-06-01", documentoEsContratoOAnexo: "anexo", activo: false, hasta: "2027-06-10" }))
      expect((await plan(state, corrected, { today })).rows.entries).toEqual(state.entries)
      // Ni quien se traslada por primera vez con un contrato antiguo en su historia.
      expect((await plan(newcomer, returns(), { today })).items.some((item) => item.reasonCode === "vuelve_a_entrar")).toBe(false)
    })
  })

  it("borrada y vuelta a anotar en Talana es la misma con otro número", async () => {
    const state = await inChome(talanaWith({ vacations: [rawVacation(1, 1, RUT, "2027-01-04", "2027-01-04", 1)] }))
    const result = await plan(state, talanaWith({ vacations: [rawVacation(8, 1, RUT, "2027-01-04", "2027-01-04", 1)] }))
    expect(result.rows.absences).toMatchObject([{ id: state.absences[0]!.id, externalId: "vac:8", status: "aprobada" }])
    expect(reasons(result)).toEqual([])

    // Con mañana y tarde, cada una con la suya. Y si ahora es por el día, es la misma con otros días.
    const half = (id: number, jornada: "M" | "T") => rawPermit(id, 1, RUT, "2026-12-16", { mediosDias: true, jornada })
    const halves = await inChome(talanaWith({ absences: [half(1, "M"), half(2, "T")] }))
    const swapped = await plan(halves, talanaWith({ absences: [half(8, "T"), half(9, "M")] }))
    expect(swapped.rows.absences).toMatchObject([{ halfDayPart: "manana", externalId: "aus:9" }, { halfDayPart: "tarde", externalId: "aus:8" }])
    const [morning] = halves.absences
    const whole = await plan({ ...halves, absences: [morning!] }, talanaWith({ absences: [rawPermit(8, 1, RUT, "2026-12-16")] }))
    expect(listed(whole)).toEqual(["ausencia diferencia distinta_en_talana dias"])
  })

  it("la diferencia de saldo de hoy es la misma mañana aunque el redondeo cambie en centésimos", async () => {
    const state = await inChome()
    const differenceAt = async (days: number) =>
      (await plan(state, talanaWith({ balances: [rawBalance(1, RUT, days, 0, TODAY)] }))).items.find((item) => item.reasonCode === "saldo_distinto")!.fingerprint
    expect(await differenceAt(11.04)).toBe(await differenceAt(11))
    expect(await differenceAt(11.5)).not.toBe(await differenceAt(11))
  })
})
