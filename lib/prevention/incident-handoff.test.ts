import { describe, expect, expectTypeOf, it } from "vitest"
import { INCIDENT_TASK_HANDOFF, re20LatestNewlyCompleted, re20NextTaskAfter, stampRe20TaskCompleters, type IncidentHandoffStage } from "@/lib/prevention/incident-handoff"
import { RE20_TASK_DEFINITIONS, re20ApplicableTaskIds } from "@/lib/prevention/incidents"
import type { Re20StageId } from "@/app/(app)/prevencion/incidentes/[id]/re20/types"

describe("traspaso del RE-20 (PV-2)", () => {
  it("cada tarea del protocolo tiene dueño, y las etapas son las del RE-20", () => {
    expect(Object.keys(INCIDENT_TASK_HANDOFF).sort()).toEqual(RE20_TASK_DEFINITIONS.map((task) => task.id).sort())
    expectTypeOf<IncidentHandoffStage>().toEqualTypeOf<Re20StageId>()
  })

  // F90: lo que se hace tras el velo de datos reservados no le llega a quien no puede abrirlos.
  it("declaraciones, entrevista y DIAT van a las reglas que exigen datos reservados; las demás tareas, no", () => {
    const sensitive = Object.entries(INCIDENT_TASK_HANDOFF).filter(([, handoff]) => handoff.rule.endsWith("_sensitive")).map(([id]) => id).sort()
    expect(sensitive).toEqual(["diat", "injured_interview", "witness_statements"])
    expect(INCIDENT_TASK_HANDOFF.witness_statements).toMatchObject({ rule: "incidents_investigate_sensitive", stage: "declaraciones" })
    expect(INCIDENT_TASK_HANDOFF.injured_interview).toMatchObject({ rule: "incidents_investigate_sensitive", stage: "declaraciones" })
    expect(INCIDENT_TASK_HANDOFF.diat).toMatchObject({ rule: "incidents_notify_sensitive", stage: "diat" })
  })

  const applicable = new Set(re20ApplicableTaskIds("work_accident"))

  it("la siguiente tarea es la próxima que aplica y no está completada; la DIAT se salta (tiene su aviso)", () => {
    const tasks = [{ id: "definitive_report", status: "completed" }, { id: "quality_review", status: "completed" }]
    expect(re20NextTaskAfter("quality_review", tasks, applicable)).toBe("diffusion")
    expect(re20NextTaskAfter("preliminary_report", [], applicable)).toBe("witness_statements")
  })

  it("un accidente de trayecto no pasa a tareas que no le aplican, y al final no hay siguiente", () => {
    const commute = new Set(re20ApplicableTaskIds("commute_accident"))
    expect(re20NextTaskAfter("witness_statements", [], commute)).toBeNull()
    expect(re20NextTaskAfter("effectiveness_verification", [], applicable)).toBeNull()
    expect(re20NextTaskAfter("no_existe", [], applicable)).toBeNull()
  })

  it("de varias tareas que pasan a completadas manda la más avanzada", () => {
    const tasks = [
      { id: "preliminary_report", status: "completed" },
      { id: "witness_statements", status: "completed" },
      { id: "notify", status: "completed" },
    ]
    expect(re20LatestNewlyCompleted(tasks, new Set(["notify"]))?.id).toBe("witness_statements")
    expect(re20LatestNewlyCompleted(tasks, new Set(tasks.map((task) => task.id)))).toBeNull()
  })
})

describe("quién cerró cada tarea (D18, IR-7)", () => {
  const stored = [
    { id: "definitive_report", status: "completed", completedByUserId: "u-investiga" },
    { id: "diffusion", status: "completed" },
    { id: "quality_review", status: "in_progress" },
  ]

  it("la tarea que pasa a completada es de quien guarda", () => {
    const [task] = stampRe20TaskCompleters([{ id: "quality_review", status: "completed" }], stored, "u-revisa")
    expect(task).toEqual({ id: "quality_review", status: "completed", completedByUserId: "u-revisa" })
  })

  it("la que ya estaba completada conserva a quien la cerró, aunque otra persona guarde después o el cliente declare otra", () => {
    const [task] = stampRe20TaskCompleters([{ id: "definitive_report", status: "completed", completedByUserId: "u-forjado" } as { id: string; status: string }], stored, "u-otro")
    expect(task).toEqual({ id: "definitive_report", status: "completed", completedByUserId: "u-investiga" })
  })

  it("una tarea completada sin quien la cerró (anterior a la marca) no se atribuye a quien guarda después", () => {
    const [task] = stampRe20TaskCompleters([{ id: "diffusion", status: "completed" }], stored, "u-otro")
    expect(task).toEqual({ id: "diffusion", status: "completed" })
    expect(task).not.toHaveProperty("completedByUserId")
  })

  it("la que se reabre o no está completada no lleva a nadie, y no se le agregan claves", () => {
    const tasks = stampRe20TaskCompleters([
      { id: "definitive_report", status: "in_progress", completedByUserId: "u-investiga" } as { id: string; status: string },
      { id: "notify", status: "pending" },
    ], stored, "u-otro")
    expect(tasks).toEqual([{ id: "definitive_report", status: "in_progress" }, { id: "notify", status: "pending" }])
    expect(tasks[0]).not.toHaveProperty("completedByUserId")
  })

  it("cerrar de nuevo un informe reabierto es de quien lo cierra ahora", () => {
    const reopened = [{ id: "definitive_report", status: "in_progress" }]
    const [task] = stampRe20TaskCompleters([{ id: "definitive_report", status: "completed" }], reopened, "u-segundo")
    expect(task).toMatchObject({ completedByUserId: "u-segundo" })
  })
})
