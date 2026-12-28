import { describe, expect, it } from "vitest"
import { computeRutDv } from "@/lib/rut"
import { parseHrAbsence, parseHrBalance, parseHrContract, parseHrPerson, parseHrVacation } from "../hr-client"
import { FakeTalana, rawAbsence, rawBalance, rawContract, rawPermit, rawPerson, rawVacation } from "./fake-talana"

const DV = computeRutDv("91000001")
const RUT = `91000001-${DV}`
const TODAY = "2026-12-10"

describe("lectura de Talana para Recursos Humanos", () => {
  it("sólo lee: ninguna función manda otro método ni un cuerpo, y el token va únicamente a Talana", async () => {
    const talana = new FakeTalana()
    talana.receipts.set(7, Buffer.from("%PDF-1.7"))
    const client = talana.client()
    expect(Object.keys(client).sort()).toEqual([
      "listAbsences", "listBalances", "listContracts", "listPeople", "listVacations", "requestCount", "vacationReceipt",
    ])
    await client.listPeople(TODAY)
    await client.listContracts()
    await client.listVacations()
    await client.listAbsences()
    await client.listBalances()
    await client.vacationReceipt(7)
    expect(client.requestCount()).toBe(6)
    for (const [url, init] of talana.fetch.mock.calls) {
      expect(new URL(String(url)).origin).toBe("https://talana.com")
      expect(init).not.toHaveProperty("method")
      expect(init).not.toHaveProperty("body")
    }
  })

  it("deja afuera sueldo, banco, previsión y salud, también en lo que no se entiende", async () => {
    const talana = new FakeTalana()
    talana.people = [rawPerson({ id: 1, rut: RUT }), { ...rawPerson({ id: 2, rut: RUT }), id: "SENSIBLE" }]
    talana.contracts = [rawContract(1, 1, RUT), rawContract(2, 1, RUT, { activo: "SENSIBLE" })]
    talana.vacations = [rawVacation(1, 1, RUT, "2026-12-07", "2026-12-07", 1), rawVacation(2, 1, RUT, "SENSIBLE", "2026-12-07", 1)]
    talana.absences = [
      rawAbsence(1, 1, RUT, "2026-12-07", "2026-12-07", 1), rawAbsence(2, 1, RUT, "2026-12-07", "SENSIBLE", 1),
      // Un tipo que no se conoce puede ser de salud: tampoco se le lee el motivo.
      rawAbsence(3, 1, RUT, "2026-12-07", "2026-12-07", 1, { tipoAusencia: "reposo" }),
    ]
    talana.balances = [rawBalance(1, RUT, 10), rawBalance(2, RUT, 10, 0, TODAY, { error: "SENSIBLE" })]
    const client = talana.client()
    const lists = [
      await client.listPeople(TODAY), await client.listContracts(), await client.listVacations(), await client.listAbsences(), await client.listBalances(),
    ]
    expect(lists.map((list) => [list.rows.length, list.rejected])).toEqual([[1, 1], [1, 1], [1, 1], [2, 1], [1, 1]])
    expect(JSON.stringify(lists)).not.toContain("SENSIBLE")
    // De lo ilegible se sabe cuál es, para no darlo por desaparecido.
    expect(lists[2]!.unreadable).toEqual([{ id: 2, personId: 1, rut: RUT }])
    expect(lists[4]!.unreadable).toEqual([{ id: null, personId: 2, rut: RUT }])
  })

  it("un error de Talana no arrastra el cuerpo de la respuesta", async () => {
    const error = await new FakeTalana().client().vacationReceipt(99).catch((caught: unknown) => caught)
    expect(String(error)).toBe("TalanaClientError: TALANA_HTTP_ERROR (HTTP 404)")
  })

  it("usa el detalle vigente, y no guarda como comuna un número de catálogo", () => {
    const upcoming = { validoDesde: "2027-05-01", emailPersonal: "futuro@correo.test" }
    const raw = rawPerson({ id: 1, rut: `91.000.001-${DV}` })
    expect(parseHrPerson({ ...raw, detalles: [upcoming, ...(raw.detalles as unknown[])] }, TODAY)).toEqual({
      id: 1, rut: RUT, birthDate: "1985-06-20", nationality: "Chilena", personalEmail: "persona1@correo.test",
      mobile: "+56911112222", phone: null, address: "Los Aromos 120", commune: null,
    })
    expect(parseHrPerson({ ...raw, rut: "91.000.001" }, TODAY)?.rut).toBeNull()
  })

  it("lee fechas en los dos órdenes y rechaza las que no existen", () => {
    expect(parseHrContract(rawContract(1, 1, RUT, { hasta: "31-12-2026" }))?.endsOn).toBe("2026-12-31")
    expect(parseHrVacation(rawVacation(1, 1, RUT, "2026-02-30", "2026-03-02", 1))).toBeNull()
    expect(parseHrVacation(rawVacation(1, 1, RUT, "2026-12-09", "2026-12-07", 1))).toBeNull()
  })

  it("el motivo se lee sólo en los permisos, y un saldo que no se puede copiar entero no se copia", () => {
    expect(parseHrAbsence(rawPermit(1, 1, RUT, "2026-12-07"))).toMatchObject({ reasonName: "Trámite personal", approved: true })
    expect(parseHrAbsence(rawAbsence(1, 1, RUT, "2026-12-07", "2026-12-07", 1, { estado: "Rechazada" }))).toMatchObject({ reasonName: null, approved: false })
    expect(parseHrBalance(rawBalance(1, RUT, 7.458, 2))).toEqual({ personId: 1, rut: RUT, asOf: "2026-12-01", normal: 7.458, progressive: 2 })
    expect(parseHrBalance({ ...rawBalance(1, RUT, 10), saldo: { diasNormales: 10, diasProgresivos: 0, diasZonaExtrema: 5 } })).toBeNull()
  })
})
