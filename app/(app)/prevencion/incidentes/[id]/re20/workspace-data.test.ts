import { describe, expect, it } from "vitest"
import {
  RE20_VERSION_CONFLICT_MESSAGE,
  appliedAfterSave,
  getIn,
  isRe20VersionConflict,
  mergeWorkspaceDraft,
  re20ChangeSummary,
  re20DoneBy,
  normalizeRe20Data,
  re20PrefillFromReport,
  re20TaskOf,
  setIn,
  sniffRe20MimeType,
  stableJson,
  withRe20TaskStatus,
} from "./workspace-data"
import { re20RelativeTime, re20StageDeadlines } from "./deadlines"
import { DEFAULT_RE20_SLA_POLICY } from "@/lib/prevention/incidents"

describe("expediente RE-20: datos del espacio de trabajo", () => {
  it("normaliza un expediente vacío con los valores por defecto del esquema", () => {
    const data = normalizeRe20Data({})
    expect(data.methodology).toBe("causal_tree")
    expect(data.preliminary.proposedMeasures).toEqual([])
    expect(data.causalTree).toEqual({ events: [], relations: [] })
  })

  it("abre un borrador con un árbol inválido sin perderlo", () => {
    const tree = { events: [{ id: "H1", description: "a", verified: false }], relations: [{ from: "H1", to: "H1", type: "chain" }] }
    const data = normalizeRe20Data({ causalTree: tree })
    expect(data.causalTree).toEqual(tree)
  })

  it("compara por contenido: orden de claves y vacíos no son cambios", () => {
    expect(stableJson({ a: 1, b: { c: "", d: null } })).toBe(stableJson({ b: {}, a: 1 }))
    expect(stableJson({ a: "x" })).not.toBe(stableJson({ a: "" }))
  })

  it("edita rutas anidadas sin mutar el original", () => {
    const original = { preliminary: { immediateActions: {} as Record<string, unknown> } }
    const next = setIn(original, ["preliminary", "immediateActions", "firstAid", "marked"], true)
    expect(getIn(next, "preliminary.immediateActions.firstAid.marked")).toBe(true)
    expect(original.preliminary.immediateActions).toEqual({})
  })

  it("materializa una tarea del protocolo sólo cuando cambia", () => {
    const data = normalizeRe20Data({})
    expect(re20TaskOf(data, "preliminary_report")).toMatchObject({ status: "pending", responsibleRole: "Jefatura de terreno" })
    const next = withRe20TaskStatus(data, "preliminary_report", "completed", "2026-10-20T12:00:00.000Z")
    expect(next.tasks).toEqual([expect.objectContaining({ id: "preliminary_report", status: "completed", completedAt: "2026-10-20T12:00:00.000Z" })])
    expect(data.tasks).toEqual([])
  })

  it("la fusión conserva quién completó la tarea cuando solo cambió otra sección", () => {
    const tasks = [{ id: "preliminary_report", status: "completed", completedByUserId: "u1" }]
    const { merged } = mergeWorkspaceDraft({ tasks, team: [] }, { tasks, team: [{ userId: "u2" }] }, { tasks, team: [] })
    expect(merged.tasks).toEqual(tasks)
  })

  it("resume en español lo que cambió y nombra a quien completó", () => {
    expect(re20ChangeSummary({ sections: ["team", "measures", "measures"], tasks: [{ id: "x", label: "Informe preliminar", status: "completed" }] }))
      .toBe("Equipo investigador · Medidas · Informe preliminar (completada)")
    expect(re20ChangeSummary({ re20WorkspaceVersion: 3 })).toBeNull()
    const task = re20TaskOf(normalizeRe20Data({}), "preliminary_report")
    expect(re20DoneBy({ ...task, completedByUserId: "u1" }, [{ id: "u1", name: "Ana Pérez" }])).toBe(" por Ana Pérez")
    expect(re20DoneBy(task, [{ id: "u1", name: "Ana Pérez" }])).toBe("")
  })

  it("fusiona en tres vías y deja conflicto sólo donde ambos cambiaron distinto", () => {
    const base = { preliminary: { weather: "Lluvia" }, measures: [], team: [] }
    const local = { preliminary: { weather: "Nublado" }, measures: [{ id: "m1" }], team: [] }
    const remote = { preliminary: { weather: "Soleado" }, measures: [], team: [{ userId: "u2" }] }
    const { merged, conflicts } = mergeWorkspaceDraft(base, local, remote)
    expect(merged.measures).toEqual([{ id: "m1" }])
    expect(merged.team).toEqual([{ userId: "u2" }])
    expect(conflicts.map((item) => item.section)).toEqual(["preliminary"])
    expect(merged.preliminary).toEqual({ weather: "Soleado" })
  })

  it("reconoce el tipo real de un anexo por su contenido", () => {
    expect(sniffRe20MimeType(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))).toBe("application/pdf")
    expect(sniffRe20MimeType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg")
    expect(sniffRe20MimeType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png")
    expect(sniffRe20MimeType(new TextEncoder().encode("hola"))).toBe("text/plain")
    expect(sniffRe20MimeType(new Uint8Array([0x00, 0x01, 0x02, 0xff, 0xfe]))).toBeNull()
  })
})

describe("expediente RE-20: dos personas guardan a la vez (IR-12, F55)", () => {
  const task = (id: string, patch: Record<string, unknown> = {}) => ({ id, status: "pending", note: null, dueAt: null, ...patch })

  it("quien registra la reunión del comité y quien completa otra etapa no se pisan: cada una es una tarea", () => {
    const base = { tasks: [task("preliminary_report", { status: "completed" }), task("diffusion")] }
    // El comité guarda la reunión post accidente; Prevención, la difusión: las dos viven en `tasks`.
    const local = { tasks: [...base.tasks, task("post_accident_meeting", { status: "completed", dueAt: "2026-12-10T12:00:00.000Z" })] }
    const remote = { tasks: [base.tasks[0], task("diffusion", { status: "completed" })] }
    const { merged, conflicts } = mergeWorkspaceDraft(base, local, remote)
    expect(conflicts).toEqual([])
    expect((merged.tasks as Array<{ id: string; status: string }>).map((item) => [item.id, item.status])).toEqual([
      ["preliminary_report", "completed"], ["diffusion", "completed"], ["post_accident_meeting", "completed"],
    ])
  })

  it("dos personas en campos distintos de la misma tarea o sección se combinan", () => {
    const base = { tasks: [task("diat")], preliminary: { weather: "Lluvia", eventDescription: "" } }
    const local = { tasks: [task("diat", { note: "Folio 123" })], preliminary: { weather: "Nublado", eventDescription: "" } }
    const remote = { tasks: [task("diat", { dueAt: "2026-12-11T12:00:00.000Z" })], preliminary: { weather: "Lluvia", eventDescription: "Cayó una carga" } }
    const { merged, conflicts } = mergeWorkspaceDraft(base, local, remote)
    expect(conflicts).toEqual([])
    expect(merged.tasks).toEqual([task("diat", { note: "Folio 123", dueAt: "2026-12-11T12:00:00.000Z" })])
    expect(merged.preliminary).toEqual({ weather: "Nublado", eventDescription: "Cayó una carga" })
  })

  it("sólo es conflicto el dato que ambas cambiaron distinto, y la sección entera queda para elegir", () => {
    const base = { tasks: [task("diat"), task("diffusion")] }
    const local = { tasks: [task("diat", { note: "Mi nota" }), task("diffusion")] }
    const remote = { tasks: [task("diat", { note: "Su nota" }), task("diffusion", { status: "completed" })] }
    const { merged, conflicts } = mergeWorkspaceDraft(base, local, remote)
    expect(conflicts.map((item) => item.section)).toEqual(["tasks"])
    // Mientras no elige, se ve lo guardado en el servidor.
    expect(merged.tasks).toEqual(remote.tasks)
  })

  it("cambiar lo mismo igual en los dos lados no es conflicto", () => {
    const base = { preliminary: { weather: "Lluvia" } }
    const { merged, conflicts } = mergeWorkspaceDraft(base, { preliminary: { weather: "Sol" } }, { preliminary: { weather: "Sol" } })
    expect(conflicts).toEqual([])
    expect(merged.preliminary).toEqual({ weather: "Sol" })
  })

  it("las medidas se fusionan por elemento: una edita una, otra agrega otra", () => {
    const base = { measures: [{ id: "M1", description: "Drenaje" }, { id: "M2", description: "Capacitar" }] }
    const local = { measures: [{ id: "M1", description: "Drenaje con rejilla" }, { id: "M2", description: "Capacitar" }] }
    const remote = { measures: [...base.measures, { id: "M3", description: "Señalética" }] }
    const { merged, conflicts } = mergeWorkspaceDraft(base, local, remote)
    expect(conflicts).toEqual([])
    expect(merged.measures).toEqual([{ id: "M1", description: "Drenaje con rejilla" }, { id: "M2", description: "Capacitar" }, { id: "M3", description: "Señalética" }])
  })

  it("editar una medida que la otra persona borró sí es conflicto", () => {
    const base = { measures: [{ id: "M1", description: "Drenaje" }] }
    const { conflicts } = mergeWorkspaceDraft(base, { measures: [{ id: "M1", description: "Drenaje con rejilla" }] }, { measures: [] })
    expect(conflicts.map((item) => item.section)).toEqual(["measures"])
  })

  it("borrar lo que la otra persona no tocó se respeta", () => {
    const base = { measures: [{ id: "M1", description: "Drenaje" }, { id: "M2", description: "Capacitar" }] }
    const { merged, conflicts } = mergeWorkspaceDraft(base, { measures: [base.measures[1]] }, { measures: [base.measures[0], { id: "M2", description: "Capacitar al turno" }] })
    expect(conflicts).toEqual([])
    expect(merged.measures).toEqual([{ id: "M2", description: "Capacitar al turno" }])
  })

  it("conserva el orden de quien reordenó; si ambas lo reordenan distinto, es conflicto", () => {
    const [m1, m2, m3] = [{ id: "M1" }, { id: "M2" }, { id: "M3" }]
    const base = { measures: [m1, m2] }
    expect(mergeWorkspaceDraft(base, { measures: [m2, m1] }, { measures: [m1, m2, m3] }).merged.measures).toEqual([m2, m1, m3])
    expect(mergeWorkspaceDraft(base, { measures: [m1, m2, m3] }, { measures: [m2, m1] }).merged.measures).toEqual([m2, m1, m3])
    expect(mergeWorkspaceDraft(base, { measures: [m2, m1] }, { measures: [m1, m2] }).conflicts).toEqual([])
    const both = mergeWorkspaceDraft({ measures: [m1, m2, m3] }, { measures: [m2, m1, m3] }, { measures: [m3, m2, m1] })
    expect(both.conflicts.map((item) => item.section)).toEqual(["measures"])
  })

  it("las listas sin id (el equipo, las relaciones del árbol) siguen siendo un solo dato", () => {
    const base = { team: [{ userId: "u1" }] }
    const { conflicts } = mergeWorkspaceDraft(base, { team: [{ userId: "u1" }, { userId: "u2" }] }, { team: [{ userId: "u1" }, { userId: "u3" }] })
    expect(conflicts.map((item) => item.section)).toEqual(["team"])
  })

  it("el árbol de causas es un solo dato: borrar un hecho y apuntarle una relación se elige, no se fusiona", () => {
    const events = [{ id: "H1", description: "Lesión" }, { id: "H2", description: "Resbalón" }]
    const base = { causalTree: { events, relations: [] } }
    // Una borra H2; la otra agrega una relación hacia H2. Fusionado quedaría una relación a un hecho inexistente.
    const local = { causalTree: { events: [events[0]], relations: [] } }
    const remote = { causalTree: { events, relations: [{ from: "H2", to: "H1", type: "chain" }] } }
    const { merged, conflicts } = mergeWorkspaceDraft(base, local, remote)
    expect(conflicts.map((item) => item.section)).toEqual(["causalTree"])
    expect(merged.causalTree).toEqual(remote.causalTree)
    // Con un solo lado cambiando, no hay nada que elegir.
    expect(mergeWorkspaceDraft(base, local, base).conflicts).toEqual([])
    expect(mergeWorkspaceDraft(base, base, remote).merged.causalTree).toEqual(remote.causalTree)
  })

  it("medidas: el mismo usuario como verificador de un lado y responsable del otro es conflicto, no una medida inválida", () => {
    const base = { measures: [{ id: "M1", description: "Drenaje", responsibleUserId: "r" }] }
    const local = { measures: [{ id: "M1", description: "Drenaje", responsibleUserId: "r", verifierUserId: "x" }] }
    const remote = { measures: [{ id: "M1", description: "Drenaje", responsibleUserId: "x" }] }
    const { merged, conflicts } = mergeWorkspaceDraft(base, local, remote)
    expect(conflicts.map((item) => item.section)).toEqual(["measures"])
    expect(merged.measures).toEqual(remote.measures)
    // Con personas distintas sí se combinan.
    const other = { measures: [{ id: "M1", description: "Drenaje", responsibleUserId: "y" }] }
    const clean = mergeWorkspaceDraft(base, local, other)
    expect(clean.conflicts).toEqual([])
    expect(clean.merged.measures).toEqual([{ id: "M1", description: "Drenaje", responsibleUserId: "y", verifierUserId: "x" }])
  })

  it("medidas: si el choque ya venía de un solo lado, no se declara conflicto (el servidor lo rechaza como siempre)", () => {
    const base = { measures: [{ id: "M1", description: "Drenaje", responsibleUserId: "r" }, { id: "M2", description: "Capacitar" }] }
    const local = { measures: [{ id: "M1", description: "Drenaje", responsibleUserId: "r", verifierUserId: "r" }, base.measures[1]] }
    const remote = { measures: [base.measures[0], { id: "M2", description: "Capacitar al turno" }] }
    expect(mergeWorkspaceDraft(base, local, remote).conflicts).toEqual([])
  })

  it("reconoce el rechazo del servidor por versión y lo dice sin pedir recargar", () => {
    expect(isRe20VersionConflict("Otra persona modificó el expediente RE-20. Conserva tu borrador y recarga para resolver el conflicto.")).toBe(true)
    expect(isRe20VersionConflict("Otra persona modificó el expediente RE-20. Recarga para resolver el conflicto.")).toBe(true)
    expect(isRe20VersionConflict("No se puede completar el informe definitivo: falta la conclusión.")).toBe(false)
    expect(isRe20VersionConflict(undefined)).toBe(false)
    expect(RE20_VERSION_CONFLICT_MESSAGE).toMatch(/Revisa y vuelve a guardar/)
    expect(RE20_VERSION_CONFLICT_MESSAGE).not.toMatch(/recarga/i)
  })
})

describe("expediente RE-20: plazos por etapa", () => {
  const incident = {
    id: "i1", code: "INC-1", companyName: "X", location: "Frente 3", occurredAt: "2026-10-20T10:00:00.000Z", knownAt: "2026-10-20T11:00:00.000Z",
    status: "under_investigation", actualSeverity: "lost_time", eventType: "work_accident", isFatalOrSerious: false, worksiteName: "Faena", version: 1,
  }

  it("cuenta el preliminar desde el evento y la DIAT desde que se conoce", () => {
    const deadlines = re20StageDeadlines({ incident, data: normalizeRe20Data({}), policy: DEFAULT_RE20_SLA_POLICY, qualityReviews: [] })
    expect(deadlines.preliminar?.dueAt).toBe("2026-10-20T13:00:00.000Z")
    expect(deadlines.diat).toMatchObject({ dueAt: "2026-10-21T11:00:00.000Z", kind: "legal" })
    expect(deadlines.investigacion).toBeUndefined()
  })

  it("el informe definitivo vence 72 h después de terminar el preliminar", () => {
    const data = withRe20TaskStatus(normalizeRe20Data({}), "preliminary_report", "completed", "2026-10-20T12:00:00.000Z")
    const deadlines = re20StageDeadlines({ incident, data, policy: DEFAULT_RE20_SLA_POLICY, qualityReviews: [] })
    expect(deadlines.investigacion?.dueAt).toBe("2026-10-23T12:00:00.000Z")
  })

  it("no hay DIAT para un cuasi accidente leve", () => {
    const deadlines = re20StageDeadlines({ incident: { ...incident, eventType: "dangerous_incident" }, data: normalizeRe20Data({}), policy: DEFAULT_RE20_SLA_POLICY, qualityReviews: [] })
    expect(deadlines.diat).toBeUndefined()
  })

  it("dice el tiempo restante en palabras", () => {
    const now = Date.parse("2026-10-20T10:00:00.000Z")
    expect(re20RelativeTime("2026-10-20T12:15:00.000Z", now)).toBe("en 2 h 15 min")
    expect(re20RelativeTime("2026-10-20T09:30:00.000Z", now)).toBe("hace 30 min")
  })
})

describe("expediente RE-20: precarga desde el reporte", () => {
  const source = { narrative: "  Se cayó una carga  ", potentialSeverity: "critical", managerName: "Ana Pérez", today: "2026-12-13" }

  it("llena sólo campos vacíos y mapea el potencial al libro", () => {
    const { data, fields } = re20PrefillFromReport(normalizeRe20Data({}), source)
    expect(data.preliminary).toMatchObject({ eventDescription: "Se cayó una carga", managerName: "Ana Pérez", reportDate: "2026-12-13" })
    expect(data.nearMiss.potential).toBe("Grave o fatal")
    expect(fields.sort()).toEqual(["eventDescription", "managerName", "potential", "reportDate"])
  })

  it("no pisa lo ya escrito", () => {
    const existing = normalizeRe20Data({ preliminary: { managerName: "Juan", eventDescription: "Mío" }, nearMiss: { potential: "Bajo" } })
    const { data, fields } = re20PrefillFromReport(existing, source)
    expect(data.preliminary.managerName).toBe("Juan")
    expect(data.preliminary.eventDescription).toBe("Mío")
    expect(data.nearMiss.potential).toBe("Bajo")
    expect(fields).toEqual(["reportDate"])
  })

  it("con «No lo sé» no precarga el potencial", () => {
    const { data, fields } = re20PrefillFromReport(normalizeRe20Data({}), { ...source, potentialSeverity: "low", potentialUnsure: true })
    expect(data.nearMiss.potential).toBeUndefined()
    expect(fields).not.toContain("potential")
  })
})

describe("expediente RE-20: lo que se ve tras confirmarse un guardado con cambio incluido (F55)", () => {
  const before = normalizeRe20Data({ preliminary: { weather: "Lluvia" } })
  const sent = withRe20TaskStatus(before, "diat", "completed", "2026-12-15T12:00:00.000Z")

  it("sin nada escrito mientras tanto, es exactamente lo confirmado", () => {
    expect(appliedAfterSave(before, before, sent)).toBe(sent)
  })

  it("lo escrito mientras el servidor respondía se conserva y se le suma lo confirmado", () => {
    const typed = normalizeRe20Data({ ...before, preliminary: { weather: "Lluvia", managerName: "Juan Soto" } })
    const shown = appliedAfterSave(before, typed, sent)
    expect(shown.preliminary.managerName).toBe("Juan Soto")
    expect(re20TaskOf(shown, "diat")).toMatchObject({ status: "completed", completedAt: "2026-12-15T12:00:00.000Z" })
  })
})
