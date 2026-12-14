import { describe, expect, it } from "vitest"
import { buildPushMessage, isPushUrgentKind, PUSH_TTL_SECONDS, PUSH_URGENT_KINDS, safePushUrl } from "@/lib/push/urgent"

describe("lista de avisos urgentes al teléfono", () => {
  it("es una lista corta y cerrada: agregar una clase obliga a tocar este test", () => {
    expect([...PUSH_URGENT_KINDS]).toEqual([
      "ot_assigned",
      "ot_returned",
      "ot_parts_received",
      "incident_serious",
      "ppa_stopped",
      "permit_stopped",
    ])
  })

  it("sólo reconoce las clases de la lista", () => {
    for (const kind of PUSH_URGENT_KINDS) expect(isPushUrgentKind(kind)).toBe(true)
    for (const other of ["system_alert", "mant_ot_assigned", "", "ot_closed", null, undefined, 3]) {
      expect(isPushUrgentKind(other)).toBe(false)
    }
  })

  it("no retiene el mensaje más de 12 horas: un aviso urgente que llega mañana ya no lo es", () => {
    expect(PUSH_TTL_SECONDS).toBe(12 * 60 * 60)
  })
})

describe("armado del mensaje", () => {
  it("lleva el enlace propio, el agrupador y textos acotados", () => {
    const message = buildPushMessage({
      kind: "ot_assigned",
      title: "Se te asignó la orden de trabajo OT-BIO-0007",
      body: "KA-135 · Camión  ·  Entra a taller\ny registra el ingreso.",
      entityHref: "/m/mantencion?ot=abc123",
      dedupeKey: "mant-ot:abc123:assigned:2",
    })
    expect(message).toEqual({
      kind: "ot_assigned",
      title: "Se te asignó la orden de trabajo OT-BIO-0007",
      body: "KA-135 · Camión · Entra a taller y registra el ingreso.",
      url: "/m/mantencion?ot=abc123",
      tag: "mant-ot:abc123:assigned:2",
    })
  })

  it("el PPA detenido no lleva el nombre del trabajador a la pantalla bloqueada", () => {
    const message = buildPushMessage({
      kind: "ppa_stopped",
      title: "PPA detenido: requiere revisión",
      body: "Juan Pérez detuvo un trabajo en Faena Norte. Revisa y registra la acción correctiva.",
      entityHref: "/prevencion/ppa/ppa-1",
    })
    expect(message.body).not.toContain("Juan")
    expect(message.body).toMatch(/Un trabajador detuvo la tarea/)
    // El resto de las clases conserva su texto.
    expect(buildPushMessage({ kind: "permit_stopped", title: "t", body: "PT-0007 · el trabajo debe detenerse." }).body).toBe("PT-0007 · el trabajo debe detenerse.")
  })

  it("recorta lo largo con puntos suspensivos", () => {
    const message = buildPushMessage({ kind: "permit_stopped", title: "T".repeat(300), body: "b".repeat(500) })
    expect(message.title).toHaveLength(90)
    expect(message.title.endsWith("…")).toBe(true)
    expect(message.body).toHaveLength(160)
    expect(message.tag).toBe("permit_stopped")
  })

  it("sólo abre rutas propias: una URL absoluta o un protocolo caen al inicio", () => {
    expect(safePushUrl("/prevencion/permisos/p1")).toBe("/prevencion/permisos/p1")
    for (const bad of ["https://evil.example/x", "//evil.example/x", "javascript:alert(1)", "\\\\evil", "", null, undefined]) {
      expect(safePushUrl(bad)).toBe("/dashboard")
    }
  })
})
