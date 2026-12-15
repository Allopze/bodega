/**
 * Guardián de la cola (B-COLA): una fuente no puede quedar sin elegibilidad ni desalineada de los repartos
 * de dueño que usan los avisos. Si alguien agrega una fuente o una regla, esto obliga a declarar el permiso.
 */
import { describe, expect, it } from "vitest"
import { QUEUE_OWNER_RULES } from "@/lib/mantencion/queue-owners"
import { NOTICE_OWNER_RULES } from "@/lib/services/notification-owners"
import { CORRECTION_OWNER_RULES } from "@/lib/services/mantencion/requests/notifications"
import { COMMITTEE_ONLY_SKIPPED_TASKS, INCIDENT_TASK_HANDOFF } from "@/lib/prevention/incident-handoff"
import { COMMITTEE_ONLY_SKIPPED_ACTIONS, WORK_QUEUE_ACTION_PERMISSIONS, WORK_QUEUE_ALSO_REQUIRED } from "@/lib/services/work-queue-eligibility"

const queuePermissions = new Set(Object.values(WORK_QUEUE_ACTION_PERMISSIONS).flat())

describe("elegibilidad de la cola", () => {
  it("quien recibe el aviso de un reparto es quien ve la fila: su permiso abre una fuente", () => {
    for (const [rule, { permission }] of Object.entries(QUEUE_OWNER_RULES)) {
      expect(queuePermissions.has(permission), `${rule}: ${permission}`).toBe(true)
    }
  })

  // Hueco previo sin resolver: `prevention:pdtp:manage` no está en ALL_MODULE_PERMISSIONS.
  it.todo("cada permiso de la cola existe en el catálogo de permisos")

  it("el borrador propio se completa con el permiso de enviar de su tipo de solicitud", () => {
    expect(WORK_QUEUE_ACTION_PERMISSIONS.solicitud_borrador).toEqual(["requests:create", "repuestos:submit", "servicios:submit"])
  })

  it("PPA: cada etapa tiene su permiso de acción, incluido declarar los controles (PV-5)", () => {
    expect(WORK_QUEUE_ACTION_PERMISSIONS.ppa).toEqual(["ppa:review", "ppa:correct", "ppa:verify", "ppa:authorize_restart"])
  })

  // PT-2 + PV-7: el aviso de «por aprobar» y de «por habilitar» llega a los titulares de estos permisos, y la fila de la
  // cola se abre con el mismo permiso: quien recibe el aviso ve la fila (NOTICE_OWNER_RULES.permit_approve / permit_activate).
  it("la fila de «Aprobar» y la de «Habilitar» se abren con el permiso de su acto, el mismo que reparte su aviso", () => {
    expect(WORK_QUEUE_ACTION_PERMISSIONS.permit_approve).toEqual(["prevention:permits:approve"])
    expect(WORK_QUEUE_ACTION_PERMISSIONS.permit_activate).toEqual(["prevention:permits:activate"])
  })

  // PV-10 (F58, F47): la sesión sin acta y la reunión extraordinaria por decidir. El aviso va a `cphs_manage` (el recordatorio
  // a los 3 y 7 días y el de la sugerencia, PV-9a) y la fila se abre con ese mismo permiso: quien recibe el aviso ve la fila.
  it("la fila de «Cerrar acta» y la de «Citar reunión» se abren con el permiso de convocar, el mismo que reparte su aviso", () => {
    expect(NOTICE_OWNER_RULES.cphs_manage.permission).toBe("prevention:cphs:manage")
    expect(WORK_QUEUE_ACTION_PERMISSIONS.cphs_minutes).toEqual([NOTICE_OWNER_RULES.cphs_manage.permission])
    expect(WORK_QUEUE_ACTION_PERMISSIONS.cphs_extraordinary).toEqual([NOTICE_OWNER_RULES.cphs_manage.permission])
    // El aviso de la convocatoria va a quien puede abrir el comité, no a quien lo convoca: otra regla, que la cola no usa.
    expect(NOTICE_OWNER_RULES.cphs_view.permission).toBe("prevention:cphs:view")
    expect(queuePermissions.has(NOTICE_OWNER_RULES.cphs_view.permission)).toBe(false)
  })

  // MEC-COR-1: «Corrección pedida». El aviso de cada destino y su fila de la cola se abren con el permiso de SU acto.
  it("la corrección de un registro se abre con quien anula; la de un ingreso y la de una nota, con quien gestiona OT y notas", () => {
    expect(WORK_QUEUE_ACTION_PERMISSIONS.mant_correction_record).toEqual(["mant:records:void"])
    expect(QUEUE_OWNER_RULES.void).toEqual({ permission: "mant:records:void", direction: "local_first" })
    expect(CORRECTION_OWNER_RULES).toEqual({ record: "mant_records_void", entry: "ot_manage", note: "np_manage" })
    // Quien recibe el aviso de cada destino es quien ve su fila: misma regla de dueño en los dos lados.
    expect(NOTICE_OWNER_RULES.mant_records_void).toBe(QUEUE_OWNER_RULES.void)
    expect(NOTICE_OWNER_RULES.ot_manage).toBe(QUEUE_OWNER_RULES.assign)
    expect(NOTICE_OWNER_RULES.np_manage).toBe(QUEUE_OWNER_RULES.notes)
    expect(WORK_QUEUE_ACTION_PERMISSIONS.mant_ot_assign).toContain(NOTICE_OWNER_RULES[CORRECTION_OWNER_RULES.entry].permission)
    expect(WORK_QUEUE_ACTION_PERMISSIONS.mant_np).toContain(NOTICE_OWNER_RULES[CORRECTION_OWNER_RULES.note].permission)
  })

  // F90: declaraciones, entrevista y DIAT/DIEP se abren tras el velo de datos reservados. El aviso («Te toca») y la fila de
  // la cola exigen los DOS permisos: el de la tarea y `view_sensitive`. Quien recibe el aviso es quien ve la fila.
  it("las tareas tras el velo de datos reservados piden los dos permisos, en el aviso y en la cola", () => {
    const SENSITIVE = "prevention:incidents:view_sensitive"
    const pairs = [
      { rule: "incidents_investigate_sensitive", source: "incident_declarations" },
      { rule: "incidents_notify_sensitive", source: "incident_diat" },
    ] as const
    for (const { rule, source } of pairs) {
      const spec: { permission: string; requires?: readonly string[] } = NOTICE_OWNER_RULES[rule]
      expect(spec.requires, rule).toEqual([SENSITIVE])
      expect(WORK_QUEUE_ACTION_PERMISSIONS[source], source).toEqual([spec.permission])
      expect(WORK_QUEUE_ALSO_REQUIRED[source], source).toEqual(spec.requires)
    }
    // Todo lo que la cola exige además de la acción tiene su regla de aviso con los mismos permisos…
    // …salvo la fila de casos reservados, cuyo aviso va a los MIEMBROS del caso (`notifyNewReservedCase`) y no a un titular de
    // permiso: no hay `NOTICE_OWNER_RULES` que alinear, y el test de abajo fija sus dos permisos.
    const sinRegla = ["reserved_case"]
    expect(Object.keys(WORK_QUEUE_ALSO_REQUIRED).sort()).toEqual([...pairs.map((pair) => pair.source), ...sinRegla].sort())
  })

  // C1: «Mis pendientes» de Legal y RRHH trae el caso reservado. La fila exige los dos permisos del caso (investigar para
  // registrar la etapa, ver para abrir su pantalla) y, además, ser miembro: eso lo comprueba la fuente en el SQL.
  it("la fila del caso reservado pide investigar y ver, igual que la pantalla del caso", () => {
    expect(WORK_QUEUE_ACTION_PERMISSIONS.reserved_case).toEqual(["prevention:reserved_case:investigate"])
    expect(WORK_QUEUE_ALSO_REQUIRED.reserved_case).toEqual(["prevention:reserved_case:view"])
  })

  // F106: el rol del comité trae `incidents:investigate` de fábrica y con él se abre la rama «incident_work», pero su parte es
  // la etapa 7. La fila y el aviso «Te toca» del preliminar y de la investigación no le llegan; los dos lados lo dicen igual.
  it("lo que la cola no ofrece a quien es sólo del comité y lo que el aviso «Te toca» no le manda son las mismas etapas, y no son las suyas", () => {
    const investigate = NOTICE_OWNER_RULES.incidents_investigate.permission
    expect(WORK_QUEUE_ACTION_PERMISSIONS.incident_work).toEqual([investigate])
    // Mismas etapas del expediente en la cola y en el aviso: la fila `preliminar` es la etapa `preliminar`, y así la otra.
    const skippedStages = COMMITTEE_ONLY_SKIPPED_TASKS.map((task) => INCIDENT_TASK_HANDOFF[task].stage)
    expect([...skippedStages].sort()).toEqual([...COMMITTEE_ONLY_SKIPPED_ACTIONS].sort())
    // Son tareas del equipo investigador (las resuelve quien tiene `investigate`).
    for (const task of COMMITTEE_ONLY_SKIPPED_TASKS) expect(INCIDENT_TASK_HANDOFF[task].rule, task).toBe("incidents_investigate")
    // Lo del comité (`cphs:manage`: reunión y seguimiento) sigue llegándole, en la cola y en el aviso.
    const committee = Object.entries(INCIDENT_TASK_HANDOFF).filter(([, handoff]) => handoff.rule === "cphs_manage")
    expect(committee.length).toBeGreaterThan(0)
    for (const [task, handoff] of committee) {
      expect(COMMITTEE_ONLY_SKIPPED_TASKS as readonly string[], task).not.toContain(task)
      expect(COMMITTEE_ONLY_SKIPPED_ACTIONS, task).not.toContain(handoff.stage)
    }
    expect(COMMITTEE_ONLY_SKIPPED_ACTIONS).not.toContain("reunion")
  })

  it("el traspaso de declaraciones, entrevista y DIAT usa las reglas de dos permisos; el resto del RE-20 no cambia", () => {
    expect(INCIDENT_TASK_HANDOFF.witness_statements.rule).toBe("incidents_investigate_sensitive")
    expect(INCIDENT_TASK_HANDOFF.injured_interview.rule).toBe("incidents_investigate_sensitive")
    expect(INCIDENT_TASK_HANDOFF.diat.rule).toBe("incidents_notify_sensitive")
    for (const task of ["preliminary_report", "definitive_report"] as const) expect(INCIDENT_TASK_HANDOFF[task].rule).toBe("incidents_investigate")
    // Quien recibe el aviso de cada tarea tiene el permiso con el que la cola abre esa rama.
    expect(WORK_QUEUE_ACTION_PERMISSIONS.incident_work).toEqual([NOTICE_OWNER_RULES.incidents_investigate.permission])
    expect(WORK_QUEUE_ACTION_PERMISSIONS.incident_notify).toEqual([NOTICE_OWNER_RULES.incidents_notify.permission])
  })
})
