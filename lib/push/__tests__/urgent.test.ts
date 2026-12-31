import { describe, expect, it } from "vitest"
import { buildPushMessage, isPushUrgentKind, pushDelivery, PUSH_TTL_SECONDS, PUSH_URGENT_KINDS, safePushUrl } from "@/lib/push/urgent"

describe("lista de avisos urgentes al teléfono", () => {
  it("es una lista corta y cerrada: agregar una clase obliga a tocar este test", () => {
    expect([...PUSH_URGENT_KINDS]).toEqual([
      "ot_assigned",
      "ot_returned",
      "ot_parts_received",
      "incident_serious",
      "ppa_stopped",
      "permit_stopped",
      "hr_pending",
      "hr_absence",
      "hr_certificate",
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
    expect(pushDelivery("ppa_stopped")).toEqual({ TTL: 12 * 60 * 60, urgency: "high" })
  })

  it("lo de Recursos Humanos espera el fin de semana y no despierta el teléfono", () => {
    for (const kind of ["hr_pending", "hr_absence", "hr_certificate"] as const) {
      expect(pushDelivery(kind)).toEqual({ TTL: 3 * 24 * 60 * 60, urgency: "normal" })
    }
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

  it("de Recursos Humanos no viaja quién pide, el motivo ni las fechas", () => {
    const input = { title: "Rosa Soto pide vacaciones", body: "04-01-2027 al 08-01-2027, 5 días hábiles. Motivo reservado", entityHref: "/mi/equipo/a-1" }
    expect(buildPushMessage({ ...input, kind: "hr_pending" })).toMatchObject({
      title: "Tienes una solicitud por resolver", body: "Abre el aviso para ver de quién es y las fechas.", url: "/mi/equipo/a-1",
    })
    for (const kind of ["hr_absence", "hr_certificate"] as const) {
      expect(buildPushMessage({ ...input, kind, title: "Rechazaron tu solicitud" }).body).not.toMatch(/2027|reservado/)
    }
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
    // Una clase que no está en FIXED_BODY conserva el texto del aviso.
    expect(buildPushMessage({ kind: "ot_assigned", title: "t", body: "KA-135 · Camión · Entra a taller." }).body).toBe("KA-135 · Camión · Entra a taller.")
  })

  it("el motivo de una suspensión de permiso (texto libre) no llega a la pantalla bloqueada", () => {
    const message = buildPushMessage({
      kind: "permit_stopped",
      title: "Permiso de trabajo suspendido",
      body: "PT-0007 · Nave de mantención: Pedro se descompensó y lo llevaron a la mutualidad. El trabajo debe detenerse. Lo reanuda Prevención.",
      entityHref: "/prevencion/permisos/p7",
    })
    expect(message.body).toBe("El trabajo debe detenerse. Abre el aviso.")
    expect(message.body).not.toMatch(/Pedro|mutualidad|PT-0007/)
    expect(message.url).toBe("/prevencion/permisos/p7")
  })

  it("el «Motivo» de una OT devuelta o reabierta (texto libre) no llega a la pantalla bloqueada", () => {
    const message = buildPushMessage({
      kind: "ot_returned",
      title: "La orden de trabajo OT-BIO-0007 volvió a taller",
      body: "KA-135 · Camión · Fue devuelta a «En taller». Registra el trabajo nuevo desde la app o desde la OT en el PC. · Motivo: el mecánico dejó el freno sin probar y el conductor se quejó",
      entityHref: "/m/mantencion?ot=abc123",
    })
    expect(message.body).toBe("La OT volvió a «En taller». Abre el aviso para ver el motivo y qué registrar.")
    expect(message.body).not.toMatch(/freno|conductor|Motivo:/)
    expect(message.url).toBe("/m/mantencion?ot=abc123")
  })

  it("recorta lo largo con puntos suspensivos", () => {
    const message = buildPushMessage({ kind: "ot_assigned", title: "T".repeat(300), body: "b".repeat(500) })
    expect(message.title).toHaveLength(90)
    expect(message.title.endsWith("…")).toBe(true)
    expect(message.body).toHaveLength(160)
    expect(message.tag).toBe("ot_assigned")
  })

  it("sólo abre rutas propias: una URL absoluta o un protocolo caen al inicio", () => {
    expect(safePushUrl("/prevencion/permisos/p1")).toBe("/prevencion/permisos/p1")
    expect(safePushUrl("/m/mantencion?ot=abc123#x")).toBe("/m/mantencion?ot=abc123#x")
    for (const bad of ["https://evil.example/x", "//evil.example/x", "javascript:alert(1)", "\\\\evil", "", null, undefined]) {
      expect(safePushUrl(bad)).toBe("/dashboard")
    }
  })

  it("el analizador de URL quita tabuladores y saltos de línea: «/\\t/evil.com» no debe terminar en «//evil.com»", () => {
    for (const bad of ["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\t\t/evil.com/x?y=1", "/\r\n/evil.com"]) {
      expect(safePushUrl(bad), JSON.stringify(bad)).toBe("/dashboard")
    }
    // Un tabulador en medio de una ruta propia sólo se normaliza: sigue siendo una ruta propia.
    expect(safePushUrl("/prevencion/per\tmisos/p1")).toBe("/prevencion/permisos/p1")
  })
})
