import { describe, expect, it } from "vitest"
import { photoCaption } from "./photo-labels"
import { gapText, recordAlertTags } from "./record-alerts"

const equipment = { code: "KA-135", plate: "RBYD-98", noPlate: false, type: "Camión", brand: "Scania", model: "R450", year: 2021, worksite: "Biodiversa", unit: "km" as const }

const clean = {
  readingJumpAlert: false, readingJumpConfirmed: false, sinOrdenTrabajo: false, outOfWorksite: false, worksiteName: "Biodiversa",
  schedule: null, milestone: null, duplicateOf: null, duplicateConfirmed: false, stampGap: null, photos: [],
  reading: 40_312, unit: "km" as const, previousReading: null, equipment, receivedAt: "2026-10-30T15:00:00.000Z", offlineSince: null,
  checklistFeatures: null, featuresAlert: null,
}

describe("alertas de un registro", () => {
  it("un registro limpio no trae ninguna", () => {
    expect(recordAlertTags(clean)).toEqual([])
  })

  it("dice cada alerta con su nombre corto y, en pantalla, qué pasó y qué hacer", () => {
    const tags = recordAlertTags({
      ...clean,
      readingJumpAlert: true, readingJumpConfirmed: true, outOfWorksite: true, worksiteName: "Santa Fe",
      previousReading: { value: 20_100, date: "2026-09-12", source: "MP-BIO-0000" },
      schedule: { name: "Camiones y tractos", version: 2, intervalValue: 20_000, suggestedIntervalValue: 40_000, manualReason: "Pedido de la jefatura" },
      duplicateOf: { id: "rec-1", folio: "MP-BIO-0001" }, duplicateConfirmed: true,
      stampGap: { hours: 2400, subject: "firma", photoId: null, at: "2026-07-22T12:00:00.000Z" },
    })
    expect(tags.map((tag) => tag.key)).toEqual(["jump", "outside", "manual", "duplicate", "stamp"])
    // El nombre corto es el del PDF y el del filtro: no cambia.
    expect(tags.map((tag) => tag.label)).toEqual([
      "Salto de lectura", "Fuera de faena", "Intervalo elegido a mano", "Preventiva duplicada", "Hora del sello y de recepción difieren más de 72 h",
    ])
    const byKey = Object.fromEntries(tags.map((tag) => [tag.key, tag]))
    expect(byKey.jump!.message).toContain("20.212 km más que la anterior (20.100 km, del 12-09-2026)")
    expect(byKey.jump!.message).toContain("El mecánico la confirmó en el teléfono")
    expect(byKey.outside!.message).toBe("Se registró en la faena Santa Fe, pero el equipo pertenece a Biodiversa.")
    expect(byKey.manual!.message).toContain("de 20.000 km en vez de la sugerida, de 40.000 km")
    expect(byKey.manual!.message).toContain("Motivo: Pedido de la jefatura.")
    expect(byKey.duplicate!.linkTo).toEqual({ id: "rec-1", folio: "MP-BIO-0001" })
    expect(byKey.duplicate!.message).toContain("confirmó en el teléfono que era otro trabajo")
    // Cada alerta dice qué hacer: nada queda sólo en un `title`.
    for (const tag of tags) {
      expect(tag.title.length).toBeGreaterThan(0)
      expect(tag.action.length).toBeGreaterThan(0)
    }
  })

  it("a quien no puede anular le manda a la jefatura en vez de decirle «anúlalo» (AR-10)", () => {
    const withAlerts = { ...clean, sinOrdenTrabajo: true, outOfWorksite: true, duplicateOf: { id: "rec-1", folio: "MP-BIO-0001" } }
    const actions = (options?: Parameters<typeof recordAlertTags>[1]) => Object.fromEntries(recordAlertTags(withAlerts, options).map((tag) => [tag.key, tag.action]))
    // Por omisión (el PDF, la lista) y con permiso: el texto de siempre.
    for (const options of [undefined, { canVoid: true }]) {
      const text = actions(options)
      expect(text.workOrder).toContain("anúlalo y que lo registren de nuevo")
      expect(text.outside).toContain("anula el registro")
      expect(text.duplicate).toBe("Si es el mismo trabajo, anula uno de los dos.")
    }
    // Sin permiso y sin el botón: sólo manda a la jefatura.
    const sin = actions({ canVoid: false })
    expect(sin.workOrder).toContain("pide al administrador de contrato que lo anule y que lo registren de nuevo")
    expect(sin.outside).toContain("pide al administrador de contrato que lo anule.")
    expect(sin.duplicate).toBe("Si es el mismo trabajo, pide al administrador de contrato que anule uno de los dos.")
    // Con el botón «Pedir anulación» a mano, lo nombra.
    const pide = actions({ canVoid: false, canRequestVoid: true })
    expect(pide.outside).toContain("pide al administrador de contrato que lo anule con «Pedir anulación»")
    expect(pide.duplicate).toContain("anule uno de los dos con «Pedir anulación»")
    for (const text of [sin, pide]) expect(Object.values(text).join(" ")).not.toMatch(/anúlalo|anula el registro|anula uno/)
  })

  it("una pauta sin motivo lo dice y pide el motivo", () => {
    const [tag] = recordAlertTags({ ...clean, schedule: { name: "P", version: 1, intervalValue: 20_000, suggestedIntervalValue: 40_000, manualReason: null } })
    expect(tag!.message).toContain("Motivo: sin motivo registrado.")
    expect(tag!.action).toContain("Pide el motivo")
  })

  it("la pauta sugerida no es «elegida a mano»", () => {
    const tags = recordAlertTags({ ...clean, schedule: { name: "P", version: 1, intervalValue: 40_000, suggestedIntervalValue: 40_000, manualReason: null } })
    expect(tags).toEqual([])
  })

  it("si la fecha que no cuadra es la de una foto, nombra la foto y enlaza a ella", () => {
    const [tag] = recordAlertTags({
      ...clean,
      photos: [
        { id: "ph-1", kind: "filtros", stampedAt: "2026-10-30T14:00:00.000Z", receivedAt: "2026-10-30T15:00:00.000Z", width: 800, height: 600 },
        { id: "ph-2", kind: "sticker", stampedAt: "2026-07-22T11:38:00.000Z", receivedAt: "2026-10-30T15:00:00.000Z", width: 800, height: 600 },
      ],
      stampGap: { hours: 2400, subject: "foto", photoId: "ph-2", at: "2026-07-22T11:38:00.000Z" },
    })
    expect(tag!.key).toBe("stamp")
    expect(tag!.label).toContain("72 h")
    expect(tag!.message).toContain("«Sticker de mantención» es del 22-07-2026, 3 meses antes de que se recibiera el registro")
    expect(tag!.action).toBe("Pide una foto nueva o confirma con el mecánico.")
    expect(tag!.anchor).toEqual({ href: "#foto-ph-2", label: "Ver la foto" })
  })

  it("si la que no cuadra es la hora de la firma, lo dice y lleva a los datos", () => {
    const [tag] = recordAlertTags({ ...clean, stampGap: { hours: 120, subject: "firma", photoId: null, at: "2026-10-25T15:00:00.000Z" } })
    expect(tag!.message).toContain("El teléfono firmó el registro el 25-10-2026")
    expect(tag!.message).toContain("5 días antes de que llegara a la plataforma")
    expect(tag!.anchor?.href).toBe("#datos-del-registro")
  })

  it("REG-1: con «sin señal» declarado la alerta sigue y muestra la hora del corte como dato, sin afirmar que no hubo corte", () => {
    const [tag] = recordAlertTags({
      ...clean,
      offlineSince: "2026-10-24T09:30:00.000Z",
      stampGap: { hours: 120, subject: "firma", photoId: null, at: "2026-10-25T15:00:00.000Z" },
    })
    expect(tag!.key).toBe("stamp")
    expect(tag!.message).toContain("5 días antes de que llegara a la plataforma")
    expect(tag!.message).toContain("El teléfono declaró que estuvo sin señal desde 24-10-2026")
    expect(tag!.message).toContain("eso puede explicar la diferencia, pero no la comprueba")
    expect(tag!.message).not.toContain("no declaró un período sin señal")
  })

  it("REG-1: con «sin señal» declarado, una foto con la brecha también lo muestra como dato", () => {
    const [tag] = recordAlertTags({
      ...clean,
      offlineSince: "2026-07-21T09:30:00.000Z",
      photos: [{ id: "ph-2", kind: "sticker", stampedAt: "2026-07-22T11:38:00.000Z", receivedAt: "2026-10-30T15:00:00.000Z", width: 800, height: 600 }],
      stampGap: { hours: 2400, subject: "foto", photoId: "ph-2", at: "2026-07-22T11:38:00.000Z" },
    })
    expect(tag!.message).toContain("«Sticker de mantención» es del 22-07-2026, 3 meses antes de que se recibiera el registro.")
    expect(tag!.message).toContain("El teléfono declaró que estuvo sin señal desde 21-07-2026")
  })
})

describe("diferencia dicha como la diría una persona", () => {
  it("horas hasta dos días, días hasta dos meses y meses después", () => {
    expect(gapText(5)).toBe("5 horas")
    expect(gapText(1)).toBe("1 hora")
    expect(gapText(120)).toBe("5 días")
    expect(gapText(2400)).toBe("3 meses")
  })
})

describe("nombre de cada foto", () => {
  it("numera sólo las que comparten tipo", () => {
    const preventive = [{ kind: "filtros" as const }, { kind: "sticker" as const }]
    expect(photoCaption(preventive, 0)).toBe("Filtros usados")
    expect(photoCaption(preventive, 1)).toBe("Sticker de mantención")
    const corrective = [{ kind: "correctiva" as const }, { kind: "correctiva" as const }, { kind: "correctiva" as const }]
    expect(photoCaption(corrective, 0)).toBe("Foto del trabajo 1 de 3")
    expect(photoCaption(corrective, 2)).toBe("Foto del trabajo 3 de 3")
    expect(photoCaption(corrective, 9)).toBe("")
  })

  it("un salto de hito dice qué tocaba, qué se hizo, quién lo decidió y el motivo (reemplaza la alerta de intervalo a mano)", () => {
    const tags = recordAlertTags({
      ...clean,
      schedule: { name: "Camiones", version: 1, intervalValue: 120_000, suggestedIntervalValue: 80_000, manualReason: "Se adelantó por la parada" },
      milestone: { covered: 120_000, due: 80_000, basis: "salto", reviewCode: null, reason: "Se adelantó por la parada", decidedByName: "Ana Pérez", decidedAt: "2026-12-03T14:00:00.000Z" },
    })
    expect(tags).toHaveLength(1)
    expect(tags[0]).toMatchObject({ key: "manual", label: "Salto de hito", title: "Salto de hito decidido por jefatura" })
    expect(tags[0]!.message).toBe("Tocaba la de 80.000 km y se hizo la de 120.000 km, que cubre las dos: lo decidió Ana Pérez el 03-12-2026. Motivo: Se adelantó por la parada.")
  })

  it("un hito por confirmar dice qué falta, por qué importa y qué hacer, sin jerga; uno pendiente o migrado no alerta aunque el intervalo difiera", () => {
    const source = {
      ...clean,
      milestone: { covered: null, due: 80_000, basis: "por_confirmar" as const, reviewCode: "salto_sin_decision", reason: null, decidedByName: null, decidedAt: null },
    }
    const review = recordAlertTags(source, { canConfirmMilestone: true })
    expect(review.map((tag) => tag.key)).toEqual(["milestone"])
    expect(review[0]!).toMatchObject({ label: "Hito por confirmar", title: "Hito por confirmar" })
    expect(review[0]!.message).toBe("Falta confirmar qué hito cubrió esta preventiva. Mientras tanto, la próxima mantención del equipo es provisoria.")
    expect(`${review[0]!.message} ${review[0]!.action}`).not.toMatch(/sin adivinar|regla anterior/)
    // Quien puede confirmarlo tiene el botón al lado: no se le manda a otra tarjeta.
    expect(review[0]!.action).toBe("Elige el hito que cubrió: queda con tu nombre y un motivo.")
    expect(review[0]!.anchor).toBeUndefined()
    // Sin permiso (o en el PDF), dice quién lo confirma y lleva al dato.
    const readOnly = recordAlertTags(source)
    expect(readOnly[0]!.action).toBe("Lo confirma quien administra las pautas.")
    expect(readOnly[0]!.anchor?.href).toBe("#datos-del-registro")
    const quiet = recordAlertTags({
      ...clean,
      schedule: { name: "Camiones", version: 1, intervalValue: 20_000, suggestedIntervalValue: 40_000, manualReason: null },
      milestone: { covered: 80_000, due: 80_000, basis: "pendiente", reviewCode: null, reason: null, decidedByName: null, decidedAt: null },
    })
    expect(quiet).toEqual([])
  })

  it("las características del teléfono distintas de la ficha dicen la diferencia y dónde queda", () => {
    const [tag] = recordAlertTags({
      ...clean,
      equipment: { ...equipment, features: ["gas"] },
      checklistFeatures: ["ampliroll"], featuresAlert: "features_outdated",
    })
    expect(tag).toMatchObject({ key: "features", title: "Características distintas a las de la ficha" })
    expect(tag!.message).toBe("El teléfono usó características distintas a las de la ficha del equipo al firmar: usó Ampliroll, que la ficha no tiene; la ficha tiene Gas, que no usó. El checklist quedó con las que usó el teléfono.")
    expect(tag!.action).toContain("Confirma con el mecánico")
    expect(tag!.anchor).toEqual({ href: "#datos-del-registro", label: "Ver la pauta usada" })
  })

  it("un registro anterior a 0408 con alerta de características dice el aviso sin inventar la diferencia", () => {
    const [tag] = recordAlertTags({ ...clean, featuresAlert: "features_outdated", checklistFeatures: ["ampliroll"] })
    expect(tag!.message).toBe("El teléfono usó características distintas a las de la ficha del equipo al firmar. El checklist quedó con las que usó el teléfono.")
  })

  it("si la app no mandó características, lo dice: el checklist tiene todos los puntos y el mecánico marca los que no aplican", () => {
    const [tag] = recordAlertTags({ ...clean, featuresAlert: "features_missing", checklistFeatures: ["ampliroll", "gas"] })
    expect(tag).toMatchObject({ key: "features", title: "La app no envió las características del equipo" })
    expect(tag!.message).toContain("El checklist se armó con todos los puntos de la pauta")
    expect(tag!.action).toContain("«No aplica»")
  })
})

describe("registro sin OT (recibido desde la fecha de corte)", () => {
  it("trae la alerta primero, con qué pasó y qué hacer, sin enlace de ancla", () => {
    const tags = recordAlertTags({ ...clean, sinOrdenTrabajo: true, readingJumpAlert: true, previousReading: null })
    expect(tags.map((tag) => tag.key)).toEqual(["workOrder", "jump"])
    expect(tags[0]).toMatchObject({ key: "workOrder", label: "Registro sin OT", title: "Registro sin orden de trabajo" })
    expect(tags[0]!.message).toContain("no está ligado a ninguna orden de trabajo")
    expect(tags[0]!.action).toContain("«Observar»")
    expect(tags[0]!.anchor).toBeUndefined()
  })

  it("un registro que no es sin OT no trae la alerta", () => {
    expect(recordAlertTags({ ...clean, sinOrdenTrabajo: false })).toEqual([])
  })
})
