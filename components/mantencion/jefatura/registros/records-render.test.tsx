// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { RecordDetail } from "@/lib/services/mantencion/records-detail"
import type { RecordListRow } from "@/lib/services/mantencion/records-query"
import { RecordAside } from "./record-aside"
import { CorrectiveSections, PreventiveSection, RecordAlerts, RecordDataSection } from "./record-sections"
import { RecordsTable } from "./records-table"
import { RecordStatusBadges } from "../shared/record-badges"
import { SummaryBar } from "@/components/ui/summary-bar"
import { recordIndicatorStats } from "@/lib/services/mantencion/records-filters"

const equipment = { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" as const }

function row(overrides: Partial<RecordListRow> = {}): RecordListRow {
  return {
    id: "rec-1", folio: "MP-BIO-0001", kind: "P", vehicleId: "veh-1", equipment, worksiteName: "Biodiversa", reading: 40_312, unit: "km",
    workDate: "2026-10-27", signedAt: "2026-10-27T15:00:00.000Z", receivedAt: "2026-10-27T15:01:00.000Z", status: "vigente", review: "pendiente",
    intervalValue: 40_000, executorKind: "yo", executorName: "Javier Roa", registeredById: "u-1", registeredByName: "Javier Roa", notDoneCount: 0,
    alerts: { jump: false, outOfWorksite: false, manualSchedule: false, milestoneToConfirm: false, duplicate: false, withoutWorkOrder: false }, workshop: null,
    canAct: true, ownRecord: false, ...overrides,
  }
}

function detail(overrides: Partial<RecordDetail> = {}): RecordDetail {
  return {
    id: "rec-1", folio: "MP-BIO-0001", kind: "P", status: "vigente", review: "pendiente", equipment, vehicleId: "veh-1", worksiteId: "ws-1", worksiteName: "Biodiversa", canAct: true,
    outOfWorksite: false, reading: 40_312, unit: "km", workDate: "2026-10-27", previousReading: { value: 20_100, date: "2026-09-12", source: "MP-BIO-0000" },
    signedAt: "2026-10-27T15:00:00.000Z", receivedAt: "2026-10-27T15:01:00.000Z", offlineSince: null, registeredById: "u-1", registeredByName: "Javier Roa", executorUserId: "u-1",
    executorKind: "yo", executorName: "Javier Roa", readingJumpAlert: false, readingJumpConfirmed: false, sinOrdenTrabajo: false, checklistFeatures: null, featuresAlert: null,
    duplicateConfirmed: false, duplicateOf: null,
    correctsRecord: null, correctedBy: null,
    schedule: { name: "Camiones y tractos", version: 2, intervalValue: 40_000, suggestedIntervalValue: 40_000, manualReason: null },
    milestone: null, milestoneCandidates: [],
    notes: "Sin novedad", corrective: null, photos: [], observations: [], voided: null, stampGap: null, history: [], pdfStorageKey: null,
    groups: [
      { name: "Motor", items: [{ key: "k1", name: "Revisión aceite motor", value: "R", reason: null, manufacturerWarning: false }] },
      { name: "Frenos", items: [{ key: "k4", name: "Revisión pastillas", value: "NR", reason: "Falta repuesto", manufacturerWarning: true }] },
    ],
    ...overrides,
  }
}

const sortHref = (key: string) => `/mantencion/registros?orden=${key}`

/** La tabla y las tarjetas conviven en el DOM (una se oculta por CSS): cada prueba mira la que le toca. */
const table = () => within(screen.getByRole("region", { name: "Registros de mantención" }))
const cards = () => within(screen.getByRole("list", { name: "Registros de mantención como tarjetas" }))

describe("lista de registros", () => {
  afterEach(cleanup)

  it("cada folio lleva al detalle con la lista de la que se viene, y los encabezados ordenables son enlaces con aria-sort", () => {
    render(<RecordsTable rows={[row()]} sort="fecha" dir="desc" sortHref={sortHref} listQuery="revision=pendiente" />)
    expect(table().getByRole("link", { name: "Ver el registro MP-BIO-0001" }).getAttribute("href")).toBe("/mantencion/registros/rec-1?lista=revision%3Dpendiente")
    expect(screen.getByRole("columnheader", { name: /^Fecha/ }).getAttribute("aria-sort")).toBe("descending")
    expect(screen.getByRole("columnheader", { name: /^Folio/ }).getAttribute("aria-sort")).toBe("none")
    expect(screen.getByRole("link", { name: /^Folio/ }).getAttribute("href")).toBe("/mantencion/registros?orden=folio")
  })

  it("la lista sin filtros también viaja: el detalle sabe que se llegó desde ella", () => {
    render(<RecordsTable rows={[row()]} sort="fecha" dir="desc" sortHref={sortHref} listQuery="" />)
    expect(table().getByRole("link", { name: "Ver el registro MP-BIO-0001" }).getAttribute("href")).toBe("/mantencion/registros/rec-1?lista=")
  })

  it("el estado es una línea principal y, como mucho, una secundaria: ítems no realizados, taller, anulado", () => {
    render(<RecordsTable
      sort="fecha" dir="desc" sortHref={sortHref} listQuery=""
      rows={[
        row({ id: "a", folio: "MP-A", notDoneCount: 2 }),
        row({ id: "b", folio: "MC-B", kind: "C", intervalValue: null, workshop: { daysStopped: 4, stale: true } }),
        row({ id: "c", folio: "MP-C", status: "anulado" }),
        row({ id: "d", folio: "MP-D", review: "revisado" }),
      ]}
    />)
    const t = table()
    expect(t.getByText("2 ítems no realizados")).toBeTruthy()
    // Taller: lo principal es «En taller · 4 días»; «Sin actualizar» va aparte, en la secundaria.
    expect(t.getByText("En taller · 4 días")).toBeTruthy()
    expect(t.getByText("Sin actualizar")).toBeTruthy()
    expect(t.getByText("No cuenta en el Panel")).toBeTruthy()
    expect(t.getByText("Anulado")).toBeTruthy()
    // «Completa» + «Revisado»: el resultado y la revisión no se mezclan en una misma línea.
    expect(t.getByText("Revisado").textContent).toBe("Revisado")
  })

  it("«Anulado» sale de `RecordStatusBadges`: el mismo rojo que en el detalle, no una insignia propia de la tabla (SIM-TRV-4)", () => {
    const { unmount } = render(<RecordStatusBadges status="anulado" review="pendiente" />)
    const reference = screen.getByText("Anulado").className
    unmount()
    render(<RecordsTable sort="fecha" dir="desc" sortHref={sortHref} listQuery="" rows={[row({ id: "c", folio: "MP-C", status: "anulado" })]} />)
    expect(table().getByText("Anulado").className).toBe(reference)
    expect(reference).toContain("danger")
  })

  it("«Sin actualizar» y «Observado» van en tono de señal, nunca en rojo", () => {
    render(<RecordsTable
      sort="fecha" dir="desc" sortHref={sortHref} listQuery=""
      rows={[row({ id: "b", folio: "MC-B", kind: "C", intervalValue: null, review: "observado", lastObservationAnswered: true, workshop: { daysStopped: 3, stale: true } })]}
    />)
    const t = table()
    for (const label of ["Sin actualizar", "Observado · con respuesta", "En taller · 3 días"]) {
      expect(t.getByText(label).className).toContain("--color-signal-ink")
      expect(t.getByText(label).className).not.toContain("--color-danger")
    }
  })

  it("REGN-4: un registro observado dice si espera al mecánico o ya tiene su respuesta, en la tabla y en las tarjetas", () => {
    render(<RecordsTable
      sort="fecha" dir="desc" sortHref={sortHref} listQuery=""
      rows={[
        row({ id: "a", folio: "MP-A", review: "observado", lastObservationAnswered: false }),
        row({ id: "b", folio: "MP-B", review: "observado", lastObservationAnswered: true }),
        // Un registro que no está observado no habla de respuestas, aunque haya tenido una antes.
        row({ id: "c", folio: "MP-C", review: "revisado", lastObservationAnswered: true }),
      ]}
    />)
    for (const scope of [table(), cards()]) {
      expect(scope.getAllByText("Observado · espera al mecánico")).toHaveLength(1)
      expect(scope.getAllByText("Observado · con respuesta")).toHaveLength(1)
      expect(scope.getByText("Revisado")).toBeTruthy()
    }
    // Cada texto cae en la fila de su registro.
    const rowOf = (folio: string) => table().getByRole("link", { name: `Ver el registro ${folio}` }).closest("tr") as HTMLElement
    expect(within(rowOf("MP-A")).getByText("Observado · espera al mecánico")).toBeTruthy()
    expect(within(rowOf("MP-B")).getByText("Observado · con respuesta")).toBeTruthy()
    expect(within(rowOf("MP-C")).queryByText(/Observado/)).toBeNull()
    // El turno de jefatura va en señal; el del mecánico no pide nada a quien mira la lista.
    expect(within(rowOf("MP-B")).getByText("Observado · con respuesta").className).toContain("--color-signal-ink")
    expect(within(rowOf("MP-A")).getByText("Observado · espera al mecánico").className).toContain("--color-text-muted")
  })

  it("una correctiva que ya no está en taller dice «Fuera de taller», no «Cerrada»; la columna se llama «Resultado» (UI-REG-24)", () => {
    render(<RecordsTable
      sort="fecha" dir="desc" sortHref={sortHref} listQuery=""
      rows={[row({ id: "c", folio: "MC-C", kind: "C", intervalValue: null, workshop: null })]}
    />)
    expect(table().getByText("Fuera de taller")).toBeTruthy()
    expect(table().queryByText("Cerrada")).toBeNull()
    expect(screen.getByRole("columnheader", { name: /^Resultado/ })).toBeTruthy()
    expect(screen.queryByRole("columnheader", { name: /^Estado/ })).toBeNull()
  })

  it("la columna se llama «Resultado del trabajo» y una correctiva hecha con una OT que sigue «En taller» lo dice con su folio (F63, D30)", () => {
    render(<RecordsTable
      sort="fecha" dir="desc" sortHref={sortHref} listQuery=""
      rows={[
        // Hecha con su OT todavía en taller: el registro no dejó el equipo en taller, la ORDEN lo retiene.
        row({ id: "c1", folio: "MC-C1", kind: "C", intervalValue: null, workshop: null, workOrder: { folio: "OT-BIO-0001", inWorkshop: true } }),
        // Su OT ya salió de taller (por recibir, cerrada…): el equipo está fuera.
        row({ id: "c2", folio: "MC-C2", kind: "C", intervalValue: null, workshop: null, workOrder: { folio: "OT-BIO-0002", inWorkshop: false } }),
        // Sin OT: como siempre.
        row({ id: "c3", folio: "MC-C3", kind: "C", intervalValue: null, workshop: null, workOrder: null }),
        // El registro mismo dejó el equipo en taller: manda lo suyo, con los días.
        row({ id: "c4", folio: "MC-C4", kind: "C", intervalValue: null, workshop: { daysStopped: 3, stale: false }, workOrder: { folio: "OT-BIO-0004", inWorkshop: true } }),
      ]}
    />)
    expect(screen.getByRole("columnheader", { name: /^Resultado del trabajo/ })).toBeTruthy()
    const resultOf = (folio: string) => within(table().getByRole("link", { name: `Ver el registro ${folio}` }).closest("tr") as HTMLElement).getAllByRole("cell").at(-1)!.textContent
    expect(resultOf("MC-C1")).toBe("En taller · OT-BIO-0001")
    expect(resultOf("MC-C2")).toBe("Fuera de taller")
    expect(resultOf("MC-C3")).toBe("Fuera de taller")
    expect(resultOf("MC-C4")).toBe("En taller · 3 días")
    // En las tarjetas, el campo lleva el mismo nombre.
    expect(cards().getAllByText("Resultado del trabajo")).toHaveLength(4)
    // La que va con la OT en taller pide atención (señal), no el tono tenue de lo resuelto.
    expect(table().getByText("En taller · OT-BIO-0001").className).toContain("--color-signal-ink")
  })

  it("el equipo se nombra como en Equipos y la OT: código primero y «Tipo · patente» debajo (UI-TRV-2)", () => {
    render(<RecordsTable sort="fecha" dir="desc" sortHref={sortHref} listQuery="" rows={[row()]} />)
    expect(table().getByText("KA-135")).toBeTruthy()
    expect(table().getByText("Camión · RBYD-98")).toBeTruthy()
  })

  it("las tarjetas llevan los títulos en `h2` (no saltan del `h1`), y lo de otra faena dice que es sólo lectura (UI-REG-9, UI-REG-7)", () => {
    render(<RecordsTable sort="fecha" dir="desc" sortHref={sortHref} listQuery="" rows={[row({ id: "a", folio: "MP-A", canAct: false, worksiteName: "Santa Fe" })]} />)
    expect(cards().getByRole("heading", { level: 2, name: "MP-A" })).toBeTruthy()
    expect(cards().getByText("De otra faena: sólo lectura")).toBeTruthy()
  })

  it("la revisión pendiente no se pinta: es lo normal y las pestañas ya cuentan lo que falta", () => {
    render(<RecordsTable rows={[row({ review: "pendiente" })]} sort="fecha" dir="desc" sortHref={sortHref} listQuery="" />)
    expect(table().queryByText("Pendiente")).toBeNull()
  })

  it("registrado por otro mecánico dice «en nombre de»", () => {
    render(<RecordsTable
      sort="fecha" dir="desc" sortHref={sortHref} listQuery=""
      rows={[row({ executorKind: "otro_mecanico", executorName: "Javier Roa", registeredByName: "Deivis González" })]}
    />)
    expect(table().getByText("Registrado por Deivis González en nombre de Javier Roa")).toBeTruthy()
  })

  it("las alertas tienen su columna «Alerta», ordenable y en el naranja de lo pendiente; «Resultado» dice sólo el resultado", () => {
    render(<RecordsTable
      sort="alerta" dir="desc" sortHref={sortHref} listQuery=""
      rows={[
        row({ id: "a", folio: "MC-A", kind: "C", intervalValue: null, alerts: { jump: true, outOfWorksite: true, manualSchedule: false, milestoneToConfirm: false, duplicate: false, withoutWorkOrder: false } }),
        row({ id: "b", folio: "MP-B", alerts: { jump: false, outOfWorksite: false, manualSchedule: false, milestoneToConfirm: true, duplicate: false, withoutWorkOrder: false } }),
        row({ id: "c", folio: "MP-C" }),
        // Un anulado ya no pide revisión: no alerta aunque la tenga.
        row({ id: "d", folio: "MP-D", status: "anulado", alerts: { jump: true, outOfWorksite: false, manualSchedule: false, milestoneToConfirm: false, duplicate: false, withoutWorkOrder: false } }),
      ]}
    />)
    const header = screen.getByRole("columnheader", { name: /^Alerta/ })
    expect(header.getAttribute("aria-sort")).toBe("descending")
    expect(within(header).getByRole("link").getAttribute("href")).toBe("/mantencion/registros?orden=alerta")
    const cells = (folio: string) => within(table().getByRole("link", { name: `Ver el registro ${folio}` }).closest("tr") as HTMLElement).getAllByRole("cell")
    // Casilla ausente (sin proveedor): Folio, Alerta, Fecha…
    const alertOf = (folio: string) => cells(folio)[1]!
    // La celda dice la acción que resuelve la alerta y deja el estado en el `title` (UIUX-231).
    expect(alertOf("MC-A").textContent).toBe("Revisar lectura: Salto de lecturaConfirmar faena: Fuera de faena")
    expect(within(alertOf("MC-A") as HTMLElement).getByTitle("Salto de lectura")).toBeTruthy()
    expect(alertOf("MC-A").querySelector("span")!.className).toContain("--color-signal-ink")
    expect(alertOf("MP-B").textContent).toBe("Confirmar hito: Hito por confirmar")
    expect(alertOf("MP-C").textContent).toBe("Sin alertas")
    expect(alertOf("MP-D").textContent).toBe("Sin alertas")
    // «Resultado» ya no repite la alerta.
    expect(cells("MC-A").at(-1)!.textContent).toBe("Fuera de taller")
    expect(table().queryByText(/^Alertas?:/)).toBeNull()
    // En las tarjetas, la alerta es un campo propio, sólo cuando la hay.
    expect(cards().getAllByText("Alerta")).toHaveLength(2)
    expect(cards().getByText(/Confirmar hito/)).toBeTruthy()
  })

  it("un equipo sin patente muestra sólo el código", () => {
    render(<RecordsTable rows={[row({ equipment: { ...equipment, plate: "MQ-01", code: "MQ-01", noPlate: true } })]} sort="fecha" dir="desc" sortHref={sortHref} listQuery="" />)
    expect(table().getByText("MQ-01").textContent).toBe("MQ-01")
    expect(table().queryByText(/·\s*MQ-01/)).toBeNull()
  })

  it("bajo md la misma lista son tarjetas, con una acción «Ver el registro» y el estado dicho igual", () => {
    render(<RecordsTable
      sort="fecha" dir="desc" sortHref={sortHref} listQuery="revision=pendiente"
      rows={[row({ id: "a", folio: "MP-A", notDoneCount: 2 }), row({ id: "b", folio: "MC-B", kind: "C", intervalValue: null, workshop: { daysStopped: 4, stale: true } })]}
    />)
    const c = cards()
    expect(c.getAllByRole("listitem")).toHaveLength(2)
    expect(c.getByRole("link", { name: "Ver el registro MP-A" }).getAttribute("href")).toBe("/mantencion/registros/a?lista=revision%3Dpendiente")
    expect(c.getByRole("link", { name: "Ver el registro MP-A" }).textContent).toBe("Ver el registro")
    expect(c.getByText("2 ítems no realizados")).toBeTruthy()
    expect(c.getByText("En taller · 4 días")).toBeTruthy()
    expect(c.getByText("Sin actualizar")).toBeTruthy()
  })
})

describe("detalle de un registro", () => {
  afterEach(cleanup)

  it("datos del registro: «Firmado el» y «Registrado por» van juntos aquí (UI-REG-18)", () => {
    render(<RecordDataSection detail={detail()} />)
    expect(screen.getByText("Firmado el")).toBeTruthy()
    expect(screen.queryByText(/Firmado en el teléfono/)).toBeNull()
    expect(screen.getByText("Registrado por")).toBeTruthy()
  })

  it("datos del registro: lectura anterior y pauta usada, que dice si se eligió a mano (el motivo lo da la alerta)", () => {
    render(<RecordDataSection detail={detail({
      schedule: { name: "Camiones y tractos", version: 2, intervalValue: 20_000, suggestedIntervalValue: 40_000, manualReason: "Pedido de la jefatura" },
      executorKind: "otro_mecanico", registeredByName: "Deivis González",
    })} />)
    expect(screen.getByText("Lectura anterior").nextSibling?.textContent).toContain("20.100 km")
    expect(screen.getByText(/intervalo elegido a mano \(el sugerido era el de 40\.000 km\)/)).toBeTruthy()
    // El motivo vive en la alerta, no en dos lugares (regla A5).
    expect(screen.queryByText(/Motivo:/)).toBeNull()
    expect(screen.getByText("Registrado por Deivis González en nombre de Javier Roa")).toBeTruthy()
  })

  it("«N de M» cuenta sólo lo aplicable: los «No aplica» no suben el total (UI-REG-15)", () => {
    const item = (name: string, value: "R" | "NR" | "NA") => ({ key: name, name, value, reason: null, manufacturerWarning: false })
    render(<PreventiveSection detail={detail({ groups: [
      { name: "Frenos", items: [item("a", "R"), item("b", "R"), item("c", "R"), item("d", "NA"), item("e", "NA")] },
      { name: "Motor", items: [item("f", "NA")] },
    ] })} />)
    expect(screen.getByText("Frenos").closest("tr")!.textContent).toContain("3 de 3")
    // Sin nada aplicable no hay cuenta que dar: no dice «0 de 1».
    expect(screen.getByText("Motor").closest("tr")!.textContent).toContain("—")
  })

  it("resultado por sistema: cuenta, no realizado con motivo y aviso del fabricante", () => {
    render(<PreventiveSection detail={detail()} />)
    expect(screen.getByText(/1 realizados · 1 no realizados · 0 no aplica/)).toBeTruthy()
    expect(screen.getByText(/Revisión pastillas \(Falta repuesto\)/)).toBeTruthy()
    expect(screen.getByText(/Confirmar con la pauta del fabricante: Revisión pastillas/)).toBeTruthy()
  })

  it("un punto no realizado muestra el detalle con que se firmó, bajo su motivo (matrices de pautas, 2026-12)", () => {
    render(<PreventiveSection detail={detail({ groups: [
      { name: "Frenos", items: [{ key: "k4", name: "Revisión pastillas", value: "NR", reason: "Falta repuesto", manufacturerWarning: false, detail: "Medir espesor en las cuatro ruedas" }] },
    ] })} />)
    expect(screen.getByText("Revisión pastillas: Medir espesor en las cuatro ruedas")).toBeTruthy()
  })

  it("las alertas son una lista con nombre: dicen qué pasó, qué hacer y enlazan al duplicado y a la foto", () => {
    render(<RecordAlerts detail={detail({
      readingJumpAlert: true, duplicateOf: { id: "rec-0", folio: "MP-BIO-0000" },
      photos: [{ id: "ph-9", kind: "sticker", stampedAt: "2026-07-22T11:38:00.000Z", receivedAt: "2026-10-27T15:01:00.000Z", width: 800, height: 600 }],
      stampGap: { hours: 2400, subject: "foto", photoId: "ph-9", at: "2026-07-22T11:38:00.000Z" },
    })} />)
    const list = screen.getByRole("list", { name: "Alertas del registro" })
    expect(within(list).getByText("Salto de lectura")).toBeTruthy()
    expect(within(list).getByRole("link", { name: "Ver MP-BIO-0000" }).getAttribute("href")).toBe("/mantencion/registros/rec-0")
    // La explicación y la acción están a la vista, no en un `title`.
    expect(within(list).getByText(/«Sticker de mantención» es del 22-07-2026/)).toBeTruthy()
    expect(within(list).getByText("Pide una foto nueva o confirma con el mecánico.")).toBeTruthy()
    expect(within(list).getByRole("link", { name: "Ver la foto" }).getAttribute("href")).toBe("#foto-ph-9")
    expect(list.querySelector("[title]")).toBeNull()
  })

  it("el aviso cuenta las alertas y no usa mayúsculas sostenidas (cabe en 390 px)", () => {
    render(<RecordAlerts detail={detail({ readingJumpAlert: true, outOfWorksite: true })} />)
    expect(screen.getByText("Este registro tiene 2 alertas")).toBeTruthy()
    expect(screen.getByRole("list", { name: "Alertas del registro" }).innerHTML).not.toContain("uppercase")
  })

  it("hito por confirmar: dos líneas sin jerga y, para quien puede, «Confirmar hito» dentro del mismo aviso", () => {
    const pending = detail({
      milestone: { covered: null, due: 80_000, basis: "por_confirmar", reviewCode: "salto_sin_decision", reason: null, decidedByName: null, decidedAt: null },
      milestoneCandidates: [80_000, 120_000],
    })
    const { unmount } = render(<RecordAlerts detail={pending} canConfirmMilestone />)
    const list = screen.getByRole("list", { name: "Alertas del registro" })
    expect(within(list).getByText("Hito por confirmar")).toBeTruthy()
    expect(within(list).getByText("Falta confirmar qué hito cubrió esta preventiva. Mientras tanto, la próxima mantención del equipo es provisoria.")).toBeTruthy()
    expect(within(list).getByRole("button", { name: "Confirmar hito" })).toBeTruthy()
    expect(list.textContent).not.toMatch(/sin adivinar|regla anterior/)
    unmount()
    // Sin permiso (supervisión) no hay botón: dice quién lo confirma y lleva al dato.
    render(<RecordAlerts detail={pending} />)
    expect(screen.queryByRole("button", { name: "Confirmar hito" })).toBeNull()
    expect(screen.getByText("Lo confirma quien administra las pautas.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ver los datos del registro" }).getAttribute("href")).toBe("#datos-del-registro")
  })

  it("la alerta de un duplicado le habla a quien puede anular y, a quien no, le manda a la jefatura (AR-10)", () => {
    const duplicate = detail({ duplicateOf: { id: "rec-0", folio: "MP-BIO-0000" } })
    const { unmount } = render(<RecordAlerts detail={duplicate} canVoid />)
    expect(screen.getByText("Si es el mismo trabajo, anula uno de los dos.")).toBeTruthy()
    unmount()
    render(<RecordAlerts detail={duplicate} canVoid={false} canRequestVoid />)
    expect(screen.queryByText("Si es el mismo trabajo, anula uno de los dos.")).toBeNull()
    expect(screen.getByText("Si es el mismo trabajo, pide al administrador de contrato que anule uno de los dos con «Pedir anulación».")).toBeTruthy()
  })

  it("el dato «Hito» sigue en los datos del registro, sin el botón (que vive en el aviso)", () => {
    render(<RecordDataSection detail={detail({
      milestone: { covered: null, due: 80_000, basis: "por_confirmar", reviewCode: "salto_sin_decision", reason: null, decidedByName: null, decidedAt: null },
      milestoneCandidates: [80_000],
    })} />)
    expect(screen.getByText("Hito")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Confirmar hito" })).toBeNull()
  })

  it("sin alertas no dibuja la lista", () => {
    render(<RecordAlerts detail={detail()} />)
    expect(screen.queryByRole("list", { name: "Alertas del registro" })).toBeNull()
  })

  it("la OT del registro es un enlace sólo para quien puede abrirla; si no, sólo el folio (UI-REG-19)", () => {
    const corrective = {
      workTypes: [], oils: [], description: "Cambio", hours: 1, inWorkshop: false, workshopEntryDate: null,
      workOrder: "OT-BIO-0001", workshopReason: null, jobs: [], drivers: [], workshop: null, updates: [],
    }
    const { unmount } = render(<CorrectiveSections
      detail={detail({ kind: "C", schedule: null, groups: [], corrective })}
      workOrder={{ id: "ot-1", folio: "OT-BIO-0001", canOpen: true, workshopEntryAt: null, workshopExitAt: null }}
    />)
    expect(screen.getByRole("link", { name: "OT-BIO-0001" }).getAttribute("href")).toBe("/mantencion/ot/ot-1")
    unmount()
    render(<CorrectiveSections
      detail={detail({ kind: "C", schedule: null, groups: [], corrective })}
      workOrder={{ id: "ot-1", folio: "OT-BIO-0001", canOpen: false, workshopEntryAt: null, workshopExitAt: null }}
    />)
    expect(screen.queryByRole("link", { name: "OT-BIO-0001" })).toBeNull()
    expect(screen.getByText("OT-BIO-0001")).toBeTruthy()
  })

  it("correctiva sin taller propio: la entrada de la OT enlazada se lee en Taller, y lo que se hizo va antes que el aceite", () => {
    const corrective = {
      workTypes: ["Mecánico"], oils: [], description: "Cambio de manguera", hours: 1, inWorkshop: false, workshopEntryDate: null,
      workOrder: "OT-BIO-0005", workshopReason: null, jobs: [], drivers: [], workshop: null, updates: [],
    }
    const { container } = render(<CorrectiveSections
      detail={detail({ kind: "C", schedule: null, groups: [], corrective })}
      workOrder={{ id: "ot-5", folio: "OT-BIO-0005", canOpen: true, workshopEntryAt: "2026-11-15T15:00:00Z", workshopExitAt: "2026-11-18T20:00:00Z" }}
    />)
    // La OT lleva el taller: el registro no lo copia, así que la ficha no debe decir «No pasó por taller».
    expect(screen.getByText("Por la OT-BIO-0005, el 15-11-2026")).toBeTruthy()
    // Y de la OT salen también la salida y los días en taller (2026-12-01).
    expect(screen.getByText("Salida de taller").nextElementSibling?.textContent).toBe("18-11-2026")
    expect(screen.getByText("Días en taller").nextElementSibling?.textContent).toBe("3 días")
    expect(screen.queryByText("No pasó por taller")).toBeNull()
    // Primero la descripción (lo que se hizo) y después el aceite.
    const description = screen.getByText("Cambio de manguera")
    const oil = screen.getByText("No se cambió aceite")
    expect(description.compareDocumentPosition(oil) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(container.textContent!.indexOf("Cambio de manguera")).toBeLessThan(container.textContent!.indexOf("No se cambió aceite"))
  })

  it("correctiva: trabajo, aceite, repuestos, taller con su novedad y conductores", () => {
    render(<CorrectiveSections detail={detail({
      kind: "C", schedule: null, groups: [],
      corrective: {
        workTypes: ["Mecánico", "Soldadura"], oils: [], description: "Cambio de manguera", hours: 3.5, inWorkshop: true, workshopEntryDate: "2026-10-24",
        workOrder: null, workshopReason: "Espera repuesto importado",
        jobs: [
          { id: "j1", workTypeName: "Mecánico", hours: 2, noParts: false, parts: [{ quantity: 2, description: "Manguera 1/2" }] },
          { id: "j2", workTypeName: "Soldadura", hours: 1.5, noParts: true, parts: [] },
        ],
        drivers: ["AEDO POLANCO JOSE A."],
        workshop: { inWorkshop: true, stale: true, lastActivityDate: "2026-10-24", exitDate: null, daysStopped: 4 },
        updates: [{ id: "u1", kind: "sigue", note: "Esperando repuesto", exitDate: null, userName: "Pedro", createdAt: "2026-10-25T12:00:00.000Z" }],
      },
    })} />)
    expect(screen.getByText("Mecánico")).toBeTruthy()
    expect(screen.getByText("Soldadura")).toBeTruthy()
    expect(screen.getByText("2 h")).toBeTruthy()
    expect(screen.getByText("1,5 h")).toBeTruthy()
    expect(screen.getByText("No se usaron repuestos.")).toBeTruthy()
    expect(screen.getByText("Espera repuesto importado")).toBeTruthy()
    expect(screen.getByText("No se cambió aceite")).toBeTruthy()
    expect(screen.getByText("3,5 h")).toBeTruthy()
    expect(screen.getByText("Manguera 1/2")).toBeTruthy()
    // Etiqueta y valor calzan: «Salida de taller» → «Aún en taller».
    expect(screen.getByText("Salida de taller")).toBeTruthy()
    expect(screen.getByText("Aún en taller")).toBeTruthy()
    // La misma cifra se llama «Días en taller» en las órdenes, el Historial y aquí.
    expect(screen.getByText("Días en taller")).toBeTruthy()
    expect(screen.queryByText("Días detenido")).toBeNull()
    expect(screen.getByText("Sin actualizar hace más de 2 días.")).toBeTruthy()
    expect(screen.getByText(/Esperando repuesto/)).toBeTruthy()
    expect(screen.getByText("AEDO POLANCO JOSE A.")).toBeTruthy()
    // Con ingreso a taller, la tarjeta «Taller» existe y no repite «No pasó por taller».
    expect(screen.getByRole("heading", { name: "Taller" })).toBeTruthy()
    expect(screen.queryByText("No pasó por taller")).toBeNull()
  })

  it("el equipo va dentro de «Datos del registro», como estaba al firmar, sin repetir código, patente ni faena (SIM-REG-2)", () => {
    render(<RecordDataSection detail={detail()} />)
    expect(screen.getByText("Camión · Scania R450 · 2021, como estaba en la ficha al firmar.")).toBeTruthy()
    // No hay una tarjeta «Equipo» aparte; código, patente y faena ya están en el título de la página.
    expect(screen.queryByRole("heading", { name: "Equipo" })).toBeNull()
    expect(screen.queryByText("Patente")).toBeNull()
    expect(screen.queryByText("Faena")).toBeNull()
    expect(screen.queryByText("Faena del equipo")).toBeNull()
    // Sin permiso para la ficha, no hay enlace (SIM-REG-1).
    expect(screen.queryByRole("link")).toBeNull()
  })

  it("fuera de faena, los datos dicen de qué faena es el equipo (lo que explica la alerta)", () => {
    render(<RecordDataSection detail={detail({ outOfWorksite: true })} />)
    expect(screen.getByText("Faena del equipo").nextElementSibling?.textContent).toBe("Biodiversa")
  })

  it("con permiso, la tarjeta enlaza a la ficha de Mantención del equipo", () => {
    render(<RecordDataSection detail={detail()} fichaHref="/flota/veh-1/mantencion" />)
    const link = screen.getByRole("link", { name: "Ver ficha de KA-135" })
    expect(link.getAttribute("href")).toBe("/flota/veh-1/mantencion")
  })

  it("«Notas del mecánico» sólo existe si hay notas (SIM-REG-2)", () => {
    const { unmount } = render(<PreventiveSection detail={detail({ notes: null })} />)
    expect(screen.queryByRole("heading", { name: "Notas del mecánico" })).toBeNull()
    unmount()
    render(<PreventiveSection detail={detail({ notes: "   " })} />)
    expect(screen.queryByRole("heading", { name: "Notas del mecánico" })).toBeNull()
  })

  it("correctiva que no pasó por taller: sin tarjeta «Taller», una línea en «Trabajo realizado» (SIM-REG-2)", () => {
    const corrective = {
      workTypes: [], oils: [], description: "Cambio de manguera", hours: 1, inWorkshop: false, workshopEntryDate: null,
      workOrder: null, workshopReason: null, jobs: [], drivers: ["AEDO POLANCO JOSE A.", "ROA PEREZ LUIS"], workshop: null, updates: [],
    }
    render(<CorrectiveSections detail={detail({ kind: "C", schedule: null, groups: [], corrective })} />)
    expect(screen.queryByRole("heading", { name: "Taller" })).toBeNull()
    expect(screen.getByText("Taller").nextElementSibling?.textContent).toBe("No pasó por taller")
    // Los conductores son un dato más de «Trabajo realizado», no una tarjeta.
    expect(screen.queryByRole("heading", { name: /Conductores/ })).toBeNull()
    expect(screen.getByText("Conductores de las últimas 24 h").nextElementSibling?.textContent).toBe("AEDO POLANCO JOSE A., ROA PEREZ LUIS")
  })

  it("la tarjeta lateral habla de registros FIRMADOS: sin otros, no dice que sea el único registro del equipo", () => {
    render(<RecordAside photos={<p>Galería</p>} detail={detail({ history: [] })} historyHref="/mantencion/registros/historicos?equipo=veh-1&periodo=todo" />)
    expect(screen.getByRole("heading", { name: "Registros firmados del equipo" })).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Historial de mantenciones del equipo" })).toBeNull()
    expect(screen.getByText("Es el único registro firmado de este equipo")).toBeTruthy()
    expect(screen.queryByText("Este es el único registro del equipo.")).toBeNull()
    expect(screen.getByRole("link", { name: "Ver el historial completo" }).getAttribute("href")).toBe("/mantencion/registros/historicos?equipo=veh-1&periodo=todo")
  })

  it("el lateral se nombra por lo que tiene: fotos, observaciones e historial (ya no trae la firma)", () => {
    render(<RecordAside photos={<p>Galería</p>} detail={detail({ history: [] })} />)
    expect(screen.getByRole("complementary", { name: "Fotos, observaciones e historial" })).toBeTruthy()
  })

  it("sin permiso para el historial (el mecánico), la tarjeta lateral no lo enlaza", () => {
    render(<RecordAside photos={<p>Galería</p>} detail={detail({ history: [] })} />)
    expect(screen.queryByRole("link", { name: "Ver el historial completo" })).toBeNull()
  })

  it("la sección de texto libre del mecánico se llama «Notas del mecánico»", () => {
    render(<PreventiveSection detail={detail()} />)
    expect(screen.getByRole("heading", { name: "Notas del mecánico" })).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Observaciones del mecánico" })).toBeNull()
  })

  it("columna lateral: sin firma repetida (vive en «Datos del registro»), observaciones con respuesta e historial", () => {
    render(<RecordAside
      photos={<p>Galería</p>}
      detail={detail({
        observations: [
          { id: "o1", text: "Falta foto", userName: "Alexis Morales", createdAt: "2026-10-27T16:00:00.000Z", response: "Ya la subí", respondedByName: "Javier Roa", respondedAt: "2026-10-27T17:00:00.000Z" },
          { id: "o2", text: "Revisar lectura", userName: "Alexis Morales", createdAt: "2026-10-27T18:00:00.000Z", response: null, respondedByName: null, respondedAt: null },
        ],
        history: [{ id: "rec-0", folio: "MP-BIO-0000", kind: "P", workDate: "2026-09-12", reading: 20_100, unit: "km", intervalValue: 20_000 }],
      })}
    />)
    // La firma (quién y cuándo) ya está en «Datos del registro»: no se repite en una tarjeta propia (UI-REG-14).
    expect(screen.queryByRole("heading", { name: "Firma del mecánico" })).toBeNull()
    expect(screen.queryByText(/segunda etapa/)).toBeNull()
    expect(screen.getByText("Ya la subí")).toBeTruthy()
    expect(screen.getByText("Aún sin respuesta del mecánico.")).toBeTruthy()
    expect(screen.getByRole("link", { name: /Preventiva 20\.000 km/ }).getAttribute("href")).toBe("/mantencion/registros/rec-0")
    // Los títulos bastan: ni la galería ni el historial llevan una bajada que repita lo que ya se ve.
    expect(screen.getByRole("heading", { name: "Fotos de respaldo" })).toBeTruthy()
    expect(screen.queryByText(/Toca una foto para ampliarla/)).toBeNull()
    expect(screen.queryByText(/Los últimos registros vigentes de este equipo/)).toBeNull()
  })
})

describe("tira de indicadores de Registros", () => {
  afterEach(cleanup)

  it("cada cifra enlaza a la lista en «Todos» con su misma consulta: la cifra y la lista cuadran aunque la pestaña sea «Por revisar» (UI-REG-13)", () => {
    const stats = recordIndicatorStats(
      { workshopEquipment: 2, workshopStale: 1, notDoneItems: 3, notDoneRecords: 2 },
      { revision: "pendiente", page: "3", faena: "ws-1", equipo: "KA-135" },
    )
    render(<SummaryBar stats={stats} />)
    const taller = new URL(screen.getByRole("link", { name: /Equipos en taller por correctiva/ }).getAttribute("href")!, "http://x")
    expect(taller.pathname).toBe("/mantencion/registros")
    expect(taller.searchParams.get("revision")).toBe("todos")
    expect(taller.searchParams.get("tipo")).toBe("C")
    expect(taller.searchParams.get("situacion")).toBe("en_taller")
    expect(taller.searchParams.get("estado")).toBe("vigente")
    // Se conserva la faena y el equipo de la consulta; la página vuelve a la primera.
    expect(taller.searchParams.get("faena")).toBe("ws-1")
    expect(taller.searchParams.get("equipo")).toBe("KA-135")
    expect(taller.searchParams.has("page")).toBe(false)

    const pendientes = new URL(screen.getByRole("link", { name: /Ítems no realizados/ }).getAttribute("href")!, "http://x")
    expect(pendientes.searchParams.get("revision")).toBe("todos")
    expect(pendientes.searchParams.get("tipo")).toBe("P")
    expect(pendientes.searchParams.get("situacion")).toBe("no_realizados")
  })

  it("un indicador en cero no se dibuja", () => {
    const stats = recordIndicatorStats({ workshopEquipment: 0, workshopStale: 0, notDoneItems: 0, notDoneRecords: 0 }, {})
    expect(stats).toEqual([])
  })
})
