/**
 * `PEND-001` (auditoría 2026-09-14): la bandeja se anuncia como «todo lo que
 * requiere tu acción», pero varias ramas seleccionaban con un permiso `:view` y
 * etiquetaban la fila con una CTA de ejecución. Al seguir el enlace, la pantalla
 * escondía el control o el Server Action rechazaba la operación: una alerta que
 * la persona no podía resolver, y un contador de pendientes lleno de tareas
 * ajenas.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  actionableQueueSources, canActOnQueueSource,
  WORK_QUEUE_ACTION_PERMISSIONS, WORK_QUEUE_ALSO_REQUIRED, type WorkQueueSource,
} from "@/lib/services/work-queue-eligibility"

/** El permiso de lectura de cada rama, que era lo que se usaba para seleccionar. */
const SOLO_LECTURA: Record<WorkQueueSource, string> = {
  pdtp: "prevention:pdtp:view",
  pdtp_capa: "prevention:pdtp:view",
  capa: "prevention:capa:view",
  documentacion: "prevention:docs:view",
  ppa: "ppa:view",
  sst: "sst:view",
  cphs: "prevention:cphs:view",
  // E2E-004: la rama de pago nace con la misma regla, así que entra a la
  // batería de paridad con su permiso de sólo lectura.
  pago_compra: "billing:view",
  // MIPER (F3): su permiso de vista es `prevention:risk:view` y NO abre ninguna
  // de sus dos ramas. El responsable nominal de una actividad queda fuera de
  // este mapa a propósito —registra con `risk:view` y su fila la emite la cola
  // con ese caso contemplado—, así que la paridad se mantiene: con el permiso
  // de lectura a secas, la bandeja no promete nada que no se pueda completar.
  miper: "prevention:risk:view",
  // Mantención («Mis pendientes»): ninguna de sus ramas se abre con un permiso de vista de OT, de notas o de registros.
  // Ver la lista de OT no es poder asignar, recibir ni dar la conformidad; ver los registros no es poder revisarlos.
  mant_ot_assign: "mant:ot:view_all",
  mant_ot_receive: "mant:ot:view_worksite",
  mant_ot_conform: "mant:ot:view_worksite",
  mant_ot_execute: "mant:ot:view_worksite",
  mant_np: "mant:np:view_worksite",
  mant_np_approve: "mant:np:view_worksite",
  mant_review: "mant:records:view_worksite",
  // «Corrección pedida» de un registro (MEC-COR-1): ver los registros no es poder anularlos, que es lo que el mecánico pide.
  mant_correction_record: "mant:records:view_worksite",
  // Incidentes (PV-3): ver el evento no es clasificarlo, investigarlo, revisarlo, avisarlo ni difundirlo.
  incident_triage: "prevention:incidents:view",
  incident_work: "prevention:incidents:view",
  incident_meeting: "prevention:cphs:view",
  // Ver el comité no es convocarlo ni cerrar su acta (PV-10).
  cphs_minutes: "prevention:cphs:view",
  cphs_extraordinary: "prevention:cphs:view",
  incident_quality: "prevention:incidents:view",
  incident_notify: "prevention:incidents:view",
  // Declaraciones y DIAT/DIEP (F90): ver el evento tampoco abre datos reservados.
  incident_declarations: "prevention:incidents:view",
  incident_diat: "prevention:incidents:view",
  incident_diffuse: "prevention:incidents:view",
  // Permisos de trabajo (PT-2): ver la lista no es aprobar ni habilitar.
  permit_approve: "prevention:permits:view",
  permit_activate: "prevention:permits:view",
  // El borrador propio: ver solicitudes no es poder crearlas ni enviarlas.
  solicitud_borrador: "requests:view_own",
  // Casos reservados (C1): ver el caso no es poder registrar sus etapas.
  reserved_case: "prevention:reserved_case:view",
  // Recursos Humanos: ver que una ausencia es de salud no es poder resolverla.
  rrhh_absence: "rrhh:health:view",
}

const FUENTES = Object.keys(WORK_QUEUE_ACTION_PERMISSIONS) as WorkQueueSource[]

describe("ver un módulo no es poder resolver su trabajo", () => {
  it.each(FUENTES)("«%s» no entra en la cola con sólo el permiso de vista", (source) => {
    expect(canActOnQueueSource([SOLO_LECTURA[source]], source)).toBe(false)
  })

  it.each(FUENTES)("«%s» entra con el permiso de su acción (y los que exige además)", (source) => {
    for (const permission of WORK_QUEUE_ACTION_PERMISSIONS[source]) {
      expect(canActOnQueueSource([SOLO_LECTURA[source], permission, ...(WORK_QUEUE_ALSO_REQUIRED[source] ?? [])], source)).toBe(true)
    }
  })

  it("una sesión sin permisos no recibe ninguna tarea", () => {
    expect(actionableQueueSources([])).toEqual([])
  })
})

describe("las ramas no se prestan permisos entre sí", () => {
  it("quien gestiona acciones del PDTP no hereda el módulo CAPA", () => {
    // `jefe_terreno`, `admin_contrato` y `supervisor_terreno` gestionan la
    // acción correctiva del PDTP sin ver CAPA: su fila tiene que seguir
    // llegando, y ninguna otra.
    const perfil = ["prevention:pdtp:view", "prevention:pdtp:action:manage"]
    expect(canActOnQueueSource(perfil, "pdtp_capa")).toBe(true)
    expect(canActOnQueueSource(perfil, "capa")).toBe(false)
    expect(canActOnQueueSource(perfil, "pdtp")).toBe(false)
  })

  it("quien ejecuta el programa no hereda sus acciones correctivas", () => {
    const perfil = ["prevention:pdtp:execute"]
    expect(canActOnQueueSource(perfil, "pdtp")).toBe(true)
    expect(canActOnQueueSource(perfil, "pdtp_capa")).toBe(false)
  })

  it("cualquiera de las transiciones de CAPA basta para tener trabajo ahí", () => {
    expect(canActOnQueueSource(["prevention:capa:close"], "capa")).toBe(true)
    expect(canActOnQueueSource(["prevention:capa:verify"], "capa")).toBe(true)
    // Pero reconciliar no es avanzar la acción.
    expect(canActOnQueueSource(["prevention:capa:reconcile"], "capa")).toBe(false)
  })

  it("un permiso de otra rama no abre la propia", () => {
    expect(canActOnQueueSource(["sst:manage"], "ppa")).toBe(false)
    expect(canActOnQueueSource(["ppa:review"], "sst")).toBe(false)
  })

  it("las ramas de Mantención son independientes entre sí", () => {
    // Recibir el equipo no es dar la conformidad (la OT no se aprueba a sí misma), ni ejecutar es gestionar.
    const mantencion = ["mant_ot_assign", "mant_ot_receive", "mant_ot_conform", "mant_ot_execute", "mant_np", "mant_np_approve", "mant_review"] as const
    for (const source of mantencion) {
      const [permission] = WORK_QUEUE_ACTION_PERMISSIONS[source]
      expect(actionableQueueSources([permission!]), `sólo ${permission}`).toEqual([source])
    }
    // El jefe recibe pero no da la conformidad: la regla de la máquina de estados de la OT.
    const jefe = ["mant:ot:manage", "mant:ot:receive", "mant:ot:execute", "mant:np:manage", "mant:records:review"]
    expect(canActOnQueueSource(jefe, "mant_ot_conform")).toBe(false)
    expect(canActOnQueueSource(jefe, "mant_ot_receive")).toBe(true)
  })
})

describe("las filas tras el velo de datos reservados piden dos permisos (F90)", () => {
  const SENSITIVE = "prevention:incidents:view_sensitive"

  it("las declaraciones y la entrevista: investigar sin abrir datos reservados no las ofrece", () => {
    expect(canActOnQueueSource(["prevention:incidents:investigate"], "incident_declarations")).toBe(false)
    expect(canActOnQueueSource([SENSITIVE], "incident_declarations")).toBe(false)
    expect(canActOnQueueSource(["prevention:incidents:investigate", SENSITIVE], "incident_declarations")).toBe(true)
  })

  it("la DIAT y la DIEP: registrar avisos sin abrir datos reservados no las ofrece", () => {
    expect(canActOnQueueSource(["prevention:incidents:notify"], "incident_diat")).toBe(false)
    expect(canActOnQueueSource(["prevention:incidents:notify", SENSITIVE], "incident_diat")).toBe(true)
  })

  it("el resto de los pasos del expediente sigue con el permiso de su acto, sin datos reservados", () => {
    expect(canActOnQueueSource(["prevention:incidents:investigate"], "incident_work")).toBe(true)
    expect(canActOnQueueSource(["prevention:incidents:notify"], "incident_notify")).toBe(true)
    // Los datos reservados solos no son una tarea.
    expect(actionableQueueSources([SENSITIVE])).toEqual([])
  })
})

describe("los casos reservados piden investigar Y ver el caso (C1)", () => {
  const VIEW = "prevention:reserved_case:view"
  const INVESTIGATE = "prevention:reserved_case:investigate"

  it("ver el caso, o sólo investigarlo, no ofrece la fila; los dos permisos sí", () => {
    expect(canActOnQueueSource([VIEW], "reserved_case")).toBe(false)
    expect(canActOnQueueSource([INVESTIGATE], "reserved_case")).toBe(false)
    expect(canActOnQueueSource([VIEW, INVESTIGATE], "reserved_case")).toBe(true)
    // Denunciar no es investigar: quien sólo puede denunciar no recibe filas de casos.
    expect(canActOnQueueSource(["prevention:reserved_case:report", VIEW], "reserved_case")).toBe(false)
  })

  it("no presta su permiso a otra rama ni toma el de otra", () => {
    expect(actionableQueueSources([VIEW, INVESTIGATE])).toEqual(["reserved_case"])
    expect(canActOnQueueSource(["prevention:incidents:investigate", "prevention:incidents:view_sensitive"], "reserved_case")).toBe(false)
  })
})

describe("el catálogo de permisos de acción", () => {
  it("ninguna rama se resuelve con un permiso de lectura", () => {
    // El defecto exacto: usar la visibilidad del módulo como proxy de capacidad.
    for (const permisos of Object.values(WORK_QUEUE_ACTION_PERMISSIONS)) {
      for (const permiso of permisos) {
        expect(permiso.endsWith(":view"), `${permiso} es un permiso de lectura`).toBe(false)
      }
    }
  })

  it("cada rama declara al menos un permiso", () => {
    for (const source of FUENTES) {
      expect(WORK_QUEUE_ACTION_PERMISSIONS[source].length).toBeGreaterThan(0)
    }
  })
})

/**
 * La política vive en un módulo aparte, así que revertirlo rompe la importación
 * en vez de devolver el defecto. Lo que sí se puede fijar es que la cola no
 * vuelva a abrir una rama con el permiso de lectura.
 */
describe("la cola no vuelve a seleccionar por visibilidad", () => {
  const source = readFileSync(path.join(__dirname, "../services/operational-work-queue.ts"), "utf8")

  it.each([
    "prevention:pdtp:view", "prevention:capa:view", "prevention:docs:view",
    "ppa:view", "sst:view", "prevention:cphs:view",
  ])("ninguna rama se abre con %s", (permiso) => {
    expect(source.includes(`hasPermission(session, "${permiso}")`)).toBe(false)
  })

  it("las siete ramas de prevención pasan por la política", () => {
    const usos = source.match(/canActOnQueueSource\(/g) ?? []
    expect(usos.length).toBeGreaterThanOrEqual(7)
  })
})
