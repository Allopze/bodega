// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { SYSTEM_PERMISSIONS, SYSTEM_ROLE_PERMISSIONS, SYSTEM_ROLES } from "@/lib/auth/system-rbac"
import { OperationalMetricsStrip } from "./operational-metrics-strip"
import {
  canSeeReservedCasesTile,
  reservedCasesMetric,
  reservedNoticeLine,
  summarizeReservedCases,
  type ReservedCaseFacts,
} from "./reserved-cases-tile"

/**
 * GR-2 (D49, M12): el tile de Legal y RRHH en Inicio. Casos abiertos, plazo más cercano y difusión semestral, sin
 * nada del relato.
 */
afterEach(cleanup)

const TODAY = "2026-12-14"

function row(over: Partial<ReservedCaseFacts> = {}): ReservedCaseFacts {
  return {
    code: "RES-2026-AAAA0001",
    category: "ley_karin",
    status: "abierto",
    derivedToDtAt: null,
    reportSentToDtAt: null,
    closedAt: null,
    // Recibido el 13-12: derivación el 16-12, investigación el 12-01.
    derivationDueAt: "2026-12-16T03:00:00.000Z",
    investigationDueAt: "2027-01-12T03:00:00.000Z",
    ...over,
  }
}

const withNotices = (periods: string[] = ["2026-S1", "2026-S2"]) => periods

describe("summarizeReservedCases", () => {
  it("cuenta los abiertos y deja fuera los cerrados y archivados", () => {
    const tile = summarizeReservedCases({
      cases: [
        row({ code: "A" }),
        row({ code: "B", status: "en_investigacion" }),
        row({ code: "C", status: "cerrado", closedAt: "2026-12-01T12:00:00.000Z" }),
        row({ code: "D", status: "archivado" }),
      ],
      noticePeriods: withNotices(),
      today: TODAY,
    })
    expect(tile.open).toBe(2)
  })

  it("el plazo más cercano de un caso recién recibido es la derivación a la IT (3 días)", () => {
    const tile = summarizeReservedCases({ cases: [row()], noticePeriods: withNotices(), today: TODAY })
    expect(tile.nearest).toMatchObject({ code: "RES-2026-AAAA0001", what: "derivar a la IT", days: 2, overdue: false, countdown: "Quedan 2 días" })
  })

  it("elige entre casos el que vence primero, y el vencido gana a cualquier vigente", () => {
    const tile = summarizeReservedCases({
      cases: [
        row({ code: "VIGENTE" }),
        row({ code: "VENCIDO", derivationDueAt: "2026-12-12T03:00:00.000Z" }),
        row({ code: "HOY", derivationDueAt: "2026-12-14T03:00:00.000Z" }),
      ],
      noticePeriods: withNotices(),
      today: TODAY,
    })
    expect(tile.nearest).toMatchObject({ code: "VENCIDO", overdue: true, days: -2, countdown: "Vencido hace 2 días" })
  })

  it("en investigación ya no hay derivación: el plazo es el de los 30 días", () => {
    const tile = summarizeReservedCases({
      cases: [row({ status: "en_investigacion" })],
      noticePeriods: withNotices(),
      today: TODAY,
    })
    expect(tile.nearest).toMatchObject({ what: "terminar la investigación", days: 29 })
  })

  it("los 30 días son sólo del caso Ley Karin", () => {
    const tile = summarizeReservedCases({
      cases: [row({ category: "denuncia_reservada", status: "en_investigacion" })],
      noticePeriods: withNotices(),
      today: TODAY,
    })
    expect(tile.open).toBe(1)
    expect(tile.nearest).toBeNull()
  })

  it("un caso derivado a la IT o con informe enviado no tiene plazo corriendo", () => {
    const tile = summarizeReservedCases({
      cases: [
        row({ code: "DERIVADO", derivedToDtAt: "2026-12-14T12:00:00.000Z" }),
        row({ code: "INFORME", status: "en_investigacion", reportSentToDtAt: "2026-12-10T12:00:00.000Z" }),
      ],
      noticePeriods: withNotices(),
      today: TODAY,
    })
    expect(tile.open).toBe(2)
    expect(tile.nearest).toBeNull()
  })

  it("lee la difusión del semestre en curso y la del anterior", () => {
    expect(summarizeReservedCases({ cases: [], noticePeriods: ["2026-S1", "2026-S2"], today: TODAY }).notice)
      .toMatchObject({ semesterLabel: "2.º semestre 2026", currentDone: true, previousMissing: false, previousLabel: "1.er semestre 2026" })
    expect(summarizeReservedCases({ cases: [], noticePeriods: ["2026-S1"], today: TODAY }).notice)
      .toMatchObject({ currentDone: false, previousMissing: false })
    expect(summarizeReservedCases({ cases: [], noticePeriods: [], today: TODAY }).notice)
      .toMatchObject({ currentDone: false, previousMissing: true })
    // El primer semestre del año mira al segundo del año anterior.
    expect(summarizeReservedCases({ cases: [], noticePeriods: ["2025-S2"], today: "2026-02-10" }).notice)
      .toMatchObject({ semesterLabel: "1.er semestre 2026", currentDone: false, previousMissing: false, previousLabel: "2.º semestre 2025" })
  })
})

describe("reservedNoticeLine", () => {
  const base = { semesterLabel: "2.º semestre 2026", previousLabel: "1.er semestre 2026" }
  it("dice cada estado de la difusión", () => {
    expect(reservedNoticeLine({ ...base, currentDone: true, previousMissing: false })).toBe("Difusión de canales del 2.º semestre 2026: registrada")
    expect(reservedNoticeLine({ ...base, currentDone: false, previousMissing: false })).toBe("Difusión de canales del 2.º semestre 2026: falta registrar")
    expect(reservedNoticeLine({ ...base, currentDone: true, previousMissing: true })).toBe("Difusión del 2.º semestre 2026 registrada; falta la del 1.er semestre 2026")
    expect(reservedNoticeLine({ ...base, currentDone: false, previousMissing: true })).toBe("Falta la difusión de canales del 1.er semestre 2026 y del 2.º semestre 2026")
  })
})

describe("reservedCasesMetric", () => {
  const done = { semesterLabel: "2.º semestre 2026", currentDone: true, previousMissing: false, previousLabel: "1.er semestre 2026" }

  it("lleva casos abiertos, plazo más cercano y difusión, y abre la página de casos", () => {
    const metric = reservedCasesMetric({
      open: 3,
      nearest: { code: "RES-2026-AAAA0001", what: "derivar a la IT", days: 2, overdue: false, countdown: "Quedan 2 días" },
      notice: done,
    })
    expect(metric).toMatchObject({
      key: "reserved-cases",
      label: "Casos reservados abiertos",
      value: 3,
      description: "Plazo más cercano: RES-2026-AAAA0001, derivar a la IT (quedan 2 días)",
      href: "/prevencion/casos-reservados",
      tone: "neutral",
      secondaryAction: { href: "/prevencion/casos-reservados" },
    })
    expect(metric.secondaryAction?.label).toContain("registrada")
  })

  it("un plazo vencido lo pone en rojo; vence hoy o falta una difusión, en naranja", () => {
    const nearest = (days: number) => ({ code: "X", what: "derivar a la IT", days, overdue: days < 0, countdown: "…" })
    expect(reservedCasesMetric({ open: 1, nearest: nearest(-1), notice: done }).tone).toBe("danger")
    expect(reservedCasesMetric({ open: 1, nearest: nearest(0), notice: done }).tone).toBe("signal")
    expect(reservedCasesMetric({ open: 1, nearest: nearest(1), notice: done }).tone).toBe("signal")
    expect(reservedCasesMetric({ open: 1, nearest: nearest(2), notice: done }).tone).toBe("neutral")
    expect(reservedCasesMetric({ open: 0, nearest: null, notice: { ...done, currentDone: false } }).tone).toBe("signal")
  })

  it("sin casos ni plazos lo dice con palabras, no con un cero pelado", () => {
    expect(reservedCasesMetric({ open: 0, nearest: null, notice: done }).description).toBe("Ninguno asignado a ti")
    expect(reservedCasesMetric({ open: 2, nearest: null, notice: done }).description).toBe("Ningún plazo corriendo")
  })

  // La entrada ni siquiera tiene relato, nombres o categoría: lo que sale del tile es código, conteo y plazos.
  it("no deja pasar nada del caso más que el código", () => {
    const tile = summarizeReservedCases({
      cases: [{ ...row(), narrative: "RELATO SECRETO", reporterName: "Nombre Apellido" } as ReservedCaseFacts],
      noticePeriods: [],
      today: TODAY,
    })
    const dump = JSON.stringify([tile, reservedCasesMetric(tile)])
    expect(dump).not.toContain("RELATO SECRETO")
    expect(dump).not.toContain("Nombre Apellido")
    expect(dump).not.toContain("ley_karin")
  })
})

describe("OperationalMetricsStrip con el tile de casos reservados", () => {
  it("dibuja los tres datos y los enlaces a la página de casos", () => {
    const tile = summarizeReservedCases({ cases: [row()], noticePeriods: ["2026-S1"], today: TODAY })
    render(<OperationalMetricsStrip metrics={[reservedCasesMetric(tile)]} />)

    expect(screen.getByText("Casos reservados abiertos")).toBeTruthy()
    expect(screen.getByText("1")).toBeTruthy()
    expect(screen.getByText("Plazo más cercano: RES-2026-AAAA0001, derivar a la IT (quedan 2 días)")).toBeTruthy()
    const notice = screen.getByRole("link", { name: "Difusión de canales del 2.º semestre 2026: falta registrar" })
    expect(notice.getAttribute("href")).toBe("/prevencion/casos-reservados")
  })
})

/**
 * No regresión para los demás roles: el tile es de quien ve o investiga casos reservados, y de fábrica ese permiso
 * es sólo de Legal y RRHH (y del administrador, que tiene todos los permisos). Ningún otro rol de sistema gana una
 * ranura en su Inicio.
 */
describe("canSeeReservedCasesTile", () => {
  const nombreDe = new Map(SYSTEM_PERMISSIONS.map((permission) => [permission.id, permission.name]))
  const permisosDe = (roleName: string) => {
    const role = SYSTEM_ROLES.find((item) => item.name === roleName)!
    return SYSTEM_ROLE_PERMISSIONS.filter((grant) => grant.roleId === role.id).map((grant) => nombreDe.get(grant.permissionId)!)
  }

  it("de los roles de sistema sólo lo ven gerente_legal_rrhh y el administrador (que tiene todo)", () => {
    const conTile = SYSTEM_ROLES.map((role) => role.name).filter((name) => canSeeReservedCasesTile(permisosDe(name)))
    expect(conTile.sort()).toEqual(["administrador", "gerente_legal_rrhh"])
  })

  it("denunciar no basta: «report» sólo ve las propias denuncias", () => {
    expect(canSeeReservedCasesTile(["prevention:reserved_case:report"])).toBe(false)
    expect(canSeeReservedCasesTile([])).toBe(false)
    expect(canSeeReservedCasesTile(["prevention:reserved_case:view"])).toBe(true)
    expect(canSeeReservedCasesTile(["prevention:reserved_case:investigate"])).toBe(true)
  })
})
