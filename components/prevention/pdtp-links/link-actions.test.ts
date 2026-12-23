import { describe, expect, it } from "vitest"
import { canTakeAction, needsAttention, primaryActionOf, worstEntry } from "./link-actions"
import { instrument, link, overview, pendingOverview } from "./test-fixtures"

describe("primaryActionOf — una acción por actividad, según su estado", () => {
  it("pendiente de vinculación: «Vincular curso», con la faena que la fila señalaba", () => {
    const action = primaryActionOf(pendingOverview({
      byWorksite: [{
        activityId: "act-2", worksiteId: "w-1", worksiteName: "Faena Norte", state: "pending_link",
        reason: "falta", nextAction: { kind: "link", connectorKey: "training", kindLabel: "Curso" },
      }],
    }))
    expect(action).toEqual({ kind: "link", label: "Vincular curso", worksiteId: "w-1" })
  })

  it("pendiente de habilitación: «Habilitar», que lleva a la pantalla del instrumento", () => {
    const draft = instrument({ status: "draft", statusLabel: "Borrador", href: "/prevencion/capacitacion?curso=c1" })
    const action = primaryActionOf(overview({
      state: "pending_enablement",
      links: [link({ instrument: draft })],
      byWorksite: [{
        activityId: "act-1", worksiteId: null, worksiteName: null, state: "pending_enablement",
        reason: "borrador", nextAction: { kind: "enable", instrument: draft },
      }],
    }))
    expect(action).toEqual({ kind: "enable", label: "Habilitar", href: "/prevencion/capacitacion?curso=c1" })
  })

  it("inválida: «Corregir», con el motivo", () => {
    const action = primaryActionOf(overview({
      state: "invalid", reason: "El curso ya no existe.",
      byWorksite: [{ activityId: "act-1", worksiteId: null, worksiteName: null, state: "invalid", reason: "x", nextAction: { kind: "fix", message: "El curso ya no existe." } }],
    }))
    expect(action).toEqual({ kind: "fix", label: "Corregir", message: "El curso ya no existe." })
  })

  it("acreditación manual: «Registrar constancia»", () => {
    const action = primaryActionOf(overview({
      state: "manual", accreditationMode: "manual",
      byWorksite: [{ activityId: "act-1", worksiteId: null, worksiteName: null, state: "manual", reason: "x", nextAction: { kind: "manual", href: "/prevencion/pdtp/actividades" } }],
    }))
    expect(action).toEqual({ kind: "manual", label: "Registrar constancia", href: "/prevencion/pdtp/actividades" })
  })

  it("sin permiso dice a quién pedírselo y no ofrece botón", () => {
    const action = primaryActionOf(pendingOverview({
      byWorksite: [{ activityId: "act-2", worksiteId: null, worksiteName: null, state: "pending_link", reason: "x", nextAction: { kind: "request", roleLabels: ["Jefatura de Prevención"] } }],
    }))
    expect(action).toEqual({ kind: "request", text: "Pídeselo a Jefatura de Prevención" })
  })

  it("configurada no ofrece nada", () => {
    expect(primaryActionOf(overview())).toBeNull()
  })

  it("sin `nextAction` del servidor se deduce del estado", () => {
    expect(primaryActionOf(pendingOverview({ byWorksite: [] }))).toEqual({ kind: "link", label: "Vincular", worksiteId: null })
  })
})

describe("needsAttention — la condición de «Requiere tu atención»", () => {
  it("cuenta lo pendiente que esta persona puede resolver", () => {
    expect(needsAttention(pendingOverview())).toBe(true)
  })

  it("no cuenta lo configurado ni lo manual", () => {
    expect(needsAttention(overview())).toBe(false)
    expect(needsAttention(overview({ state: "manual" }))).toBe(false)
  })

  it("sin permiso de vincular no cuenta «Vincular» ni «Corregir», aunque el servidor las haya resuelto como acciones", () => {
    // El Centro resuelve `nextAction` con permisos de lectura: quien sólo mira recibía «Vincular»
    // y la fila contaba aunque la pantalla le diga «Pídeselo a …».
    expect(needsAttention(pendingOverview(), { canLink: false })).toBe(false)
    expect(needsAttention(overview({
      state: "invalid",
      byWorksite: [{ activityId: "act-1", worksiteId: null, worksiteName: null, state: "invalid", reason: "x", nextAction: { kind: "fix", message: "x" } }],
    }), { canFix: false })).toBe(false)
    // Con permiso (o sin decirlo) cuenta como siempre.
    expect(needsAttention(pendingOverview(), { canLink: true })).toBe(true)
    expect(needsAttention(pendingOverview())).toBe(true)
  })

  it("«Habilitar» lleva a la pantalla del instrumento: cuenta aunque no pueda vincular", () => {
    const draft = instrument({ status: "draft", statusLabel: "Borrador", href: "/prevencion/capacitacion?curso=c1" })
    expect(needsAttention(overview({
      state: "pending_enablement",
      byWorksite: [{ activityId: "act-1", worksiteId: null, worksiteName: null, state: "pending_enablement", reason: "x", nextAction: { kind: "enable", instrument: draft } }],
    }), { canLink: false })).toBe(true)
  })

  it("no cuenta lo pendiente cuya única salida es pedírselo a otro (TB3 y TB5 cuadran)", () => {
    expect(needsAttention(pendingOverview({
      byWorksite: [{ activityId: "act-2", worksiteId: null, worksiteName: null, state: "pending_link", reason: "x", nextAction: { kind: "request", roleLabels: [] } }],
    }))).toBe(false)
  })
})

describe("canTakeAction — lo que esta persona puede resolver", () => {
  it("cada acción exige su permiso; sólo un `false` explícito la esconde", () => {
    expect(canTakeAction({ kind: "link", label: "Vincular curso", worksiteId: null }, { canLink: false })).toBe(false)
    expect(canTakeAction({ kind: "fix", label: "Corregir", message: "x" }, { canFix: false })).toBe(false)
    expect(canTakeAction({ kind: "enable", label: "Habilitar", href: "/x" }, { canEnable: false })).toBe(false)
    expect(canTakeAction({ kind: "link", label: "Vincular curso", worksiteId: null }, {})).toBe(true)
    // «Pídeselo a …» nunca es una acción; la constancia no exige permiso de configuración.
    expect(canTakeAction({ kind: "request", text: "Pídeselo a …" }, {})).toBe(false)
    expect(canTakeAction({ kind: "manual", label: "Registrar constancia", href: "/x" }, { canLink: false, canFix: false, canEnable: false })).toBe(true)
    expect(canTakeAction({ kind: "manual", label: "Registrar constancia", href: "/x" }, { canRecordManual: false })).toBe(false)
  })

  it("«Requiere tu atención» no cuenta «Corregir» ni «Habilitar» que la persona no puede resolver", () => {
    const draft = instrument({ status: "draft", statusLabel: "Borrador", href: "/prevencion/capacitacion?curso=c1" })
    const enable = overview({
      state: "pending_enablement",
      byWorksite: [{ activityId: "act-1", worksiteId: null, worksiteName: null, state: "pending_enablement", reason: "x", nextAction: { kind: "enable", instrument: draft } }],
    })
    const fix = overview({
      state: "invalid",
      byWorksite: [{ activityId: "act-1", worksiteId: null, worksiteName: null, state: "invalid", reason: "x", nextAction: { kind: "fix", message: "x" } }],
    })
    expect(needsAttention(enable, { canEnable: false })).toBe(false)
    expect(needsAttention(enable, { canEnable: true })).toBe(true)
    expect(needsAttention(fix, { canFix: false })).toBe(false)
    expect(needsAttention(fix, { canFix: true })).toBe(true)
  })
})

describe("worstEntry", () => {
  it("toma la peor faena", () => {
    const entry = worstEntry(overview({
      state: "pending_link",
      byWorksite: [
        { activityId: "a", worksiteId: "w1", worksiteName: "Norte", state: "configured", reason: "", nextAction: null },
        { activityId: "a", worksiteId: "w2", worksiteName: "Sur", state: "pending_link", reason: "", nextAction: null },
      ],
    }))
    expect(entry?.worksiteName).toBe("Sur")
  })
})
