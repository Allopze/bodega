import { describe, expect, it } from "vitest"
import {
  assertIncidentTransition,
  incidentNotificationDeadline,
  incidentTransitionIssues,
  incidentRequiresCapa,
  requiredIncidentNotificationTypes,
} from "@/lib/services/prevention-incidents"

const INVESTIGADOR = "u-investiga"
const CERRADOR = "u-cierra"

const incident = {
  status: "pending_verification",
  eventType: "work_accident",
  actualSeverity: "lost_time",
  potentialSeverity: "high",
  isFatalOrSerious: false,
  immediateMeasures: "Área aislada y atención inicial registrada",
}

describe("prevention incident legal workflow", () => {
  it("calculates the DIAT/DIEP deadline as exactly 24 elapsed hours from knowledge", () => {
    expect(incidentNotificationDeadline("2026-09-06T01:30:00-04:00")).toBe("2026-09-07T05:30:00.000Z")
  })

  it("creates separate legal lanes without pretending they are the principal state", () => {
    expect(requiredIncidentNotificationTypes({ eventType: "work_accident", isFatalOrSerious: false })).toEqual(["diat"])
    expect(requiredIncidentNotificationTypes({ eventType: "suspected_occupational_disease", isFatalOrSerious: false })).toEqual(["diep"])
    expect(requiredIncidentNotificationTypes({ eventType: "work_accident", isFatalOrSerious: true })).toEqual([
      "diat", "fatal_dt", "fatal_seremi", "restart_authorization",
    ])
  })

  it("INC-06: el accidente de trayecto sólo lleva DIAT, aunque sea grave", () => {
    expect(requiredIncidentNotificationTypes({ eventType: "commute_accident", isFatalOrSerious: true })).toEqual(["diat"])
    expect(requiredIncidentNotificationTypes({ eventType: "commute_accident", isFatalOrSerious: false })).toEqual(["diat"])
  })

  it("blocks closure while a legal lane is overdue even if investigation and CAPA are done", () => {
    expect(() => assertIncidentTransition({
      incident,
      toStatus: "closed",
      permissions: ["prevention:incidents:close"],
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      actorUserId: CERRADOR,
      capaStatuses: ["closed"],
      notificationLanes: [{ notificationType: "diat", status: "overdue", evidenceReference: null }],
    })).toThrow(/pendientes\/atrasados/i)
  })

  it("requires notification evidence and closed CAPA before closing", () => {
    expect(() => assertIncidentTransition({
      incident,
      toStatus: "closed",
      permissions: ["prevention:incidents:close"],
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      actorUserId: CERRADOR,
      capaStatuses: ["verified"],
      notificationLanes: [{ notificationType: "diat", status: "sent", evidenceReference: "folio-1" }],
    })).toThrow(/CAPA deben estar cerradas/i)
    expect(() => assertIncidentTransition({
      incident,
      toStatus: "closed",
      permissions: ["prevention:incidents:close"],
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      actorUserId: CERRADOR,
      capaStatuses: ["closed"],
      notificationLanes: [{ notificationType: "diat", status: "sent", evidenceReference: null }],
    })).toThrow(/requieren evidencia/i)
  })

  it("allows closure only after all independent gates are satisfied", () => {
    expect(() => assertIncidentTransition({
      incident,
      toStatus: "closed",
      permissions: ["prevention:incidents:close"],
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      actorUserId: CERRADOR,
      capaStatuses: ["closed"],
      notificationLanes: [{ notificationType: "diat", status: "sent", evidenceReference: "folio-1" }],
    })).not.toThrow()
  })

  it("requires CAPA for high-potential and lost-time events", () => {
    expect(incidentRequiresCapa({ actualSeverity: "none", potentialSeverity: "high", isFatalOrSerious: false })).toBe(true)
    expect(incidentRequiresCapa({ actualSeverity: "lost_time", potentialSeverity: "low", isFatalOrSerious: false })).toBe(true)
    expect(incidentRequiresCapa({ actualSeverity: "minor", potentialSeverity: "low", isFatalOrSerious: false })).toBe(false)
  })

  /* Quinta compuerta, y la única sobre personas. Las otras cuatro miran el
   * estado del caso; un expediente cerrado tiene que poder demostrar además
   * quién lo firmó, y hasta ahora el mismo que investigó podía cerrarlo. */
  it("blocks closure by the same person who completed the investigation", () => {
    expect(() => assertIncidentTransition({
      incident,
      toStatus: "closed",
      permissions: ["prevention:incidents:close"],
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      actorUserId: INVESTIGADOR,
      capaStatuses: ["closed"],
      notificationLanes: [{ notificationType: "diat", status: "sent", evidenceReference: "folio-1" }],
    })).toThrow(/no puede cerrar el incidente/i)
  })

  it("lets the technical head close an investigation they completed themselves", () => {
    expect(() => assertIncidentTransition({
      incident,
      toStatus: "closed",
      permissions: ["prevention:incidents:close", "prevention:sign_own_work"],
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      actorUserId: INVESTIGADOR,
      capaStatuses: ["closed"],
      notificationLanes: [{ notificationType: "diat", status: "sent", evidenceReference: "folio-1" }],
    })).not.toThrow()
  })

  /**
   * INC-002 (auditoría 2026-09-14) — La excepción de firma propia recae en el
   * mismo rol que ejecuta la prevención (`prevencionista` tiene
   * `prevention:sign_own_work` y a la vez investiga, redacta la MIPER y
   * propone la CAPA). Lo que se corrigió: ejercerla dejó de ser invisible. El
   * cierre devuelve si hizo falta la excepción, y el expediente lo dice; antes
   * un cierre firmado por quien investigó quedaba idéntico a uno firmado por
   * dos personas distintas.
   */
  it("dice cuándo el cierre necesitó la excepción de firma propia", () => {
    const conExcepcion = assertIncidentTransition({
      incident,
      toStatus: "closed",
      permissions: ["prevention:incidents:close", "prevention:sign_own_work"],
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      actorUserId: INVESTIGADOR,
      capaStatuses: ["closed"],
      notificationLanes: [{ notificationType: "diat", status: "sent", evidenceReference: "folio-1" }],
    })
    expect(conExcepcion.ownWorkExceptionUsed).toBe(true)
  })

  it("no consume la excepción cuando la investigación la firmó otra persona", () => {
    const sinExcepcion = assertIncidentTransition({
      incident,
      toStatus: "closed",
      permissions: ["prevention:incidents:close", "prevention:sign_own_work"],
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      actorUserId: "otra-persona",
      capaStatuses: ["closed"],
      notificationLanes: [{ notificationType: "diat", status: "sent", evidenceReference: "folio-1" }],
    })
    // Tener el permiso no significa haberlo usado: si no había a quién
    // separar, la excepción no se consumió y no hay nada que registrar.
    expect(sinExcepcion.ownWorkExceptionUsed).toBe(false)
  })

  /* La exención levanta el eslabón del actor, no las compuertas de estado: con
   * `sign_own_work` igual no se cierra un caso con CAPA abiertas. */
  it("does not let the exemption skip the state gates", () => {
    expect(() => assertIncidentTransition({
      incident,
      toStatus: "closed",
      permissions: ["prevention:incidents:close", "prevention:sign_own_work"],
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      actorUserId: INVESTIGADOR,
      capaStatuses: ["verified"],
      notificationLanes: [{ notificationType: "diat", status: "sent", evidenceReference: "folio-1" }],
    })).toThrow(/CAPA deben estar cerradas/i)
  })

  /* IR-5: una sola función dice qué falta y de ella sale el error del servidor, con los mismos hechos. */
  describe("incidentTransitionIssues (IR-5)", () => {
    const facts = {
      incident,
      permissions: ["prevention:incidents:close"],
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      actorUserId: CERRADOR,
      capaStatuses: ["closed"],
      notificationLanes: [{ notificationType: "diat", status: "sent", evidenceReference: "folio-1" }],
    }

    it("sin faltantes no devuelve nada, y entonces el servidor no rechaza", () => {
      expect(incidentTransitionIssues({ ...facts, toStatus: "closed" })).toEqual([])
      expect(() => assertIncidentTransition({ ...facts, toStatus: "closed" })).not.toThrow()
    })

    it("lista todo lo que falta para cerrar, y el servidor lanza el primero de la lista", () => {
      const broken = {
        ...facts,
        investigationCompleted: false,
        capaStatuses: ["verified", "pending"],
        notificationLanes: [{ notificationType: "diat", status: "overdue", evidenceReference: null }],
        peopleWithoutSexCount: 2,
        incidentCreatedAt: "2026-12-12T12:00:00.000Z",
      }
      const issues = incidentTransitionIssues({ ...broken, toStatus: "closed" })
      expect(issues.map((issue) => issue.code)).toEqual(["investigation", "capa_open", "sex_missing", "notices_pending"])
      expect(issues.map((issue) => issue.target)).toEqual(["investigacion", "capa", "people", "notices"])
      expect(() => assertIncidentTransition({ ...broken, toStatus: "closed" })).toThrow(issues[0]!.message)
    })

    it("si el informe definitivo ya está cerrado, lo que falta de la investigación es la revisión de calidad", () => {
      const [issue] = incidentTransitionIssues({ ...facts, investigationCompleted: false, definitiveReportCompleted: true, toStatus: "closed" })
      expect(issue).toMatchObject({ code: "investigation", target: "calidad" })
    })

    it("sin CAPA lo lista como faltante aunque no haya dónde crearla; con CAPA sin verificar lo dice con su cuenta", () => {
      const toVerification = { ...facts, incident: { ...incident, status: "pending_capa" }, toStatus: "pending_verification" as const, permissions: ["prevention:incidents:investigate"] }
      expect(incidentTransitionIssues({ ...toVerification, capaStatuses: [] })).toEqual([
        expect.objectContaining({ code: "capa_missing", target: "capa", message: "La clasificación exige al menos una acción CAPA." }),
      ])
      const [unverified] = incidentTransitionIssues({ ...toVerification, capaStatuses: ["pending", "in_progress", "verified"] })
      expect(unverified).toMatchObject({ code: "capa_unverified", label: "Verificar las 2 acciones CAPA pendientes" })
      expect(incidentTransitionIssues({ ...toVerification, capaStatuses: ["verified", "closed"] })).toEqual([])
    })

    it("la evidencia faltante de un aviso ya enviado se lista aparte de los avisos pendientes", () => {
      const issues = incidentTransitionIssues({
        ...facts,
        toStatus: "closed",
        notificationLanes: [
          { notificationType: "diat", status: "sent", evidenceReference: null },
          { notificationType: "fatal_dt", status: "pending", evidenceReference: null },
        ],
      })
      expect(issues.map((issue) => issue.code)).toEqual(["notices_pending", "notices_evidence"])
    })

    // Antes lo probaba la E2E de RE-20 pulsando «Avanzar»; desde IR-5 la pantalla deshabilita el botón y lista el faltante,
    // así que la regla del servidor queda cubierta aquí.
    it("pasar a CAPA con la investigación sin terminar lo lista, y el servidor lo rechaza con ese mensaje", () => {
      const toCapa = {
        ...facts,
        incident: { ...incident, status: "under_investigation" },
        permissions: ["prevention:incidents:investigate"],
        toStatus: "pending_capa" as const,
      }
      const pending = { ...toCapa, investigationCompleted: false, definitiveReportCompleted: true }
      expect(incidentTransitionIssues(pending)).toEqual([expect.objectContaining({
        code: "investigation",
        target: "calidad",
        label: "Aprobar la revisión de calidad del informe definitivo",
        message: "La clasificación exige completar la investigación antes de pasar a CAPA.",
      })])
      expect(() => assertIncidentTransition(pending)).toThrow("La clasificación exige completar la investigación antes de pasar a CAPA.")
      expect(incidentTransitionIssues(toCapa)).toEqual([])
    })

    it("una transición inválida o sin permiso devuelve solo eso", () => {
      expect(incidentTransitionIssues({ ...facts, toStatus: "pending_capa" })).toEqual([expect.objectContaining({ code: "invalid_transition" })])
      expect(incidentTransitionIssues({ ...facts, permissions: [], toStatus: "closed" })).toEqual([expect.objectContaining({ code: "forbidden" })])
    })
  })

  /* D18 (F75): «completó la investigación» es quien terminó el informe definitivo más todo el equipo; el revisor de
   * calidad, que está fuera del equipo, sí puede cerrar. `sign_own_work` se mantiene. */
  describe("quién puede cerrar (D18)", () => {
    const base = {
      incident,
      toStatus: "closed" as const,
      investigationCompleted: true,
      investigationCompletedByUserId: INVESTIGADOR,
      investigationTeamUserIds: [INVESTIGADOR, "u-equipo"],
      capaStatuses: ["closed"],
      notificationLanes: [{ notificationType: "diat", status: "sent", evidenceReference: "folio-1" }],
    }

    it("el revisor de calidad, ajeno al equipo y al informe, sí cierra", () => {
      expect(() => assertIncidentTransition({ ...base, permissions: ["prevention:incidents:close"], actorUserId: "u-revisor" })).not.toThrow()
    })

    it("un integrante del equipo no cierra aunque no haya firmado el informe", () => {
      expect(() => assertIncidentTransition({ ...base, permissions: ["prevention:incidents:close"], actorUserId: "u-equipo" }))
        .toThrow(/no puede cerrar el incidente/i)
      expect(incidentTransitionIssues({ ...base, permissions: ["prevention:incidents:close"], actorUserId: "u-equipo" }).map((issue) => issue.code)).toEqual(["own_work"])
    })

    it("quien terminó el informe definitivo no cierra aunque no figure en el equipo", () => {
      expect(() => assertIncidentTransition({ ...base, investigationTeamUserIds: [], permissions: ["prevention:incidents:close"], actorUserId: INVESTIGADOR }))
        .toThrow(/no puede cerrar el incidente/i)
    })

    it("`sign_own_work` exime también a un integrante del equipo, y el cierre deja rastro de que la usó", () => {
      const result = assertIncidentTransition({ ...base, permissions: ["prevention:incidents:close", "prevention:sign_own_work"], actorUserId: "u-equipo" })
      expect(result.ownWorkExceptionUsed).toBe(true)
    })

    it("sin equipo registrado solo rige la firma del informe (casos anteriores)", () => {
      const { investigationTeamUserIds: _team, ...legacy } = base
      expect(() => assertIncidentTransition({ ...legacy, permissions: ["prevention:incidents:close"], actorUserId: "u-equipo" })).not.toThrow()
    })
  })

})
