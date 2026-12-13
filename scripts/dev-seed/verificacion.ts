import { createHash } from "node:crypto"
import { CHOME_PERMIT_TYPES } from "../../lib/prevention/permits"
import { INSPECCION_EPP } from "../../lib/sst/definitions/inspeccion-epp"
import { INSPECCION_EXTINTORES } from "../../lib/sst/definitions/inspeccion-extintores"
import { eppMatrixRow, EPP_USE_SECTION_ID } from "../../lib/sst/definitions/inspeccion-epp-sections"
import { daysAgo, iso, type SeedContext, type SeedResult } from "./shared"

/**
 * Datos que las pasadas de verificación (auditoría por perspectivas) necesitan y los demás módulos no
 * dejan: un registro por estado de OT y de CAPA, los cinco tipos de permiso de trabajo con permisos en
 * varios estados, una plantilla de inspección de EPP de ~60 filas, otra oficial con su fuente, un PDTP en
 * revisión, notas de pedido con equipo detenido y compras de repuestos asignadas a equipos.
 *
 * Todo con ids fijos `dev-ver-*` e inserción con `on conflict do nothing`: correrlo dos veces no duplica.
 * Sin esto, verificar en vivo mide un ambiente vacío y no fricciones.
 */
export async function seedVerificacion(context: SeedContext): Promise<SeedResult> {
  const { sql, apply, today, base, actor, log } = context
  const notes: string[] = []
  let inserted = 0
  let skipped = 0

  const put = async (table: string, row: Record<string, unknown>): Promise<void> => {
    if (!apply) {
      skipped += 1
      return
    }
    const done = await sql`insert into ${sql(table)} ${sql(row as never)} on conflict do nothing returning 1`
    inserted += done.length
  }
  // Texto JSON: postgres.js lo envía tal cual y Postgres lo convierte a jsonb según la columna.
  const json = (value: unknown) => JSON.stringify(value)
  const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex")
  const day = (offset: number) => iso(daysAgo(today, offset)).slice(0, 10)
  const at = (offset: number) => iso(daysAgo(today, offset))

  const jefeMant = actor("dev-jefe-mant")
  const mecanico = actor("dev-mecanico")
  const prev = actor("dev-prev")
  const prevFaena = actor("dev-prev-faena")

  const vehicles = base.fuelVehicles.filter((vehicle) => vehicle.worksiteId)
  const site = base.worksites[0]
  if (vehicles.length === 0 || !site) {
    return { domain: "verificacion", inserted, skipped, notes: ["Sin equipos con faena; no se sembró nada."] }
  }

  /* ── OT en cada estado ──────────────────────────────────────────────────── */
  const otStates = ["solicitada", "asignada", "en_ejecucion", "trabajo_terminado", "recepcionada", "cerrada", "anulada"] as const
  const otIds: Record<string, string> = {}
  for (const [index, status] of otStates.entries()) {
    const vehicle = vehicles[index % vehicles.length]!
    const id = `dev-ver-ot-${status}`
    otIds[status] = id
    const assigned = status !== "solicitada" && status !== "anulada"
    const inShop = ["en_ejecucion", "trabajo_terminado", "recepcionada", "cerrada"].includes(status)
    const finished = ["trabajo_terminado", "recepcionada", "cerrada"].includes(status)
    const received = status === "recepcionada" || status === "cerrada"
    await put("mant_work_orders", {
      id,
      folio: `OT-VER-${String(index + 1).padStart(4, "0")}`,
      vehicle_id: vehicle.id,
      worksite_id: vehicle.worksiteId,
      equipment_snapshot: json({ code: vehicle.plate, plate: vehicle.plate, type: vehicle.type, worksite: site.name }),
      repair: true,
      maintenance: false,
      request_date: day(20),
      requested_by_user_id: mecanico,
      requester_name: "Mecánico (verificación)",
      repair_description: `Falla de demostración en estado ${status}.`,
      status,
      action_type: "correctiva",
      created_at: at(20),
      updated_at: at(1),
      ...(assigned && { assigned_to_user_id: mecanico, assigned_by_user_id: jefeMant, assigned_at: at(18) }),
      ...(inShop && {
        workshop_kind: "interno",
        workshop_entry_at: at(15),
        estimated_delivery_date: day(-3),
        started_at: at(15),
        started_by_user_id: mecanico,
      }),
      ...(finished && { workshop_exit_at: at(5), finished_at: at(5), finished_by_user_id: mecanico }),
      ...(received && {
        received_at: at(4),
        received_by_user_id: jefeMant,
        received_recorded_at: at(4),
        receiver_name: "Jefe de mantención (verificación)",
      }),
      ...(status === "cerrada" && {
        faena_received_at: at(2),
        faena_received_by_user_id: jefeMant,
        faena_receiver_name: "Jefe de faena (verificación)",
        closed_at: at(2),
      }),
      ...(status === "anulada" && { voided_at: at(10), voided_by_user_id: jefeMant, void_reason: "Anulada en la demostración." }),
    })
  }

  /* ── Notas de pedido con equipo detenido ────────────────────────────────── */
  const stoppedVehicle = vehicles[2 % vehicles.length]!
  for (const [index, status] of (["enviada", "en_compra"] as const).entries()) {
    const id = `dev-ver-np-${index + 1}`
    await put("mant_parts_notes", {
      id,
      code: `NP-VER-${String(index + 1).padStart(4, "0")}`,
      work_order_id: otIds.en_ejecucion,
      vehicle_id: stoppedVehicle.id,
      worksite_id: stoppedVehicle.worksiteId,
      requested_by_user_id: mecanico,
      equipment_stopped: true,
      urgent: index === 0,
      notes: "Equipo detenido a la espera del repuesto.",
      status,
      created_at: at(6 - index),
      updated_at: at(2),
    })
    await put("mant_parts_note_items", {
      id: `${id}-item-1`,
      note_id: id,
      description: index === 0 ? "Bomba de agua" : "Filtro hidráulico",
      quantity: 1,
      sort_order: 0,
      ...(status === "en_compra" && { resolution: "en_compra", resolved_at: at(2), resolved_by_user_id: jefeMant }),
    })
  }

  /* ── CAPA en cada estado ────────────────────────────────────────────────── */
  const capaStates = ["pending", "in_progress", "pending_verification", "verified", "closed", "reopened", "cancelled"] as const
  for (const [index, status] of capaStates.entries()) {
    const step = ["in_progress", "pending_verification", "verified", "closed", "reopened"].includes(status)
    await put("prevention_capa_actions", {
      id: `dev-ver-capa-${status}`,
      code: `CAPA-VER-${String(index + 1).padStart(4, "0")}`,
      source_type: "manual",
      source_id: "dev-ver",
      worksite_id: site.id,
      finding: `Hallazgo de demostración (${status}).`,
      action_description: `Acción correctiva de demostración en estado ${status}.`,
      priority: "medium",
      target_date: day(-15 + index * 7),
      status,
      responsible_user_id: prevFaena,
      created_by_user_id: prev,
      created_at: at(40),
      updated_at: at(3),
      ...(step && { started_by_user_id: prevFaena, started_at: at(30) }),
      ...(["pending_verification", "verified", "closed"].includes(status) && { completed_by_user_id: prevFaena, completed_at: at(20) }),
      ...(["verified", "closed"].includes(status) && { verified_by_user_id: prev, verified_at: at(12) }),
      ...(status === "closed" && { closed_by_user_id: prev, closed_at: at(8), effectiveness_status: "effective" }),
      ...(status === "reopened" && { reopened_by_user_id: prev, reopened_at: at(5), reopened_reason: "La causa reapareció." }),
      ...(status === "cancelled" && { cancelled_by_user_id: prev, cancelled_at: at(9), cancellation_reason: "Duplicada con otra acción." }),
    })
  }

  /* ── Tipos de permiso y permisos en varios estados ──────────────────────── */
  const permitTypeIds: Record<string, string> = {}
  for (const type of CHOME_PERMIT_TYPES) {
    permitTypeIds[type.code] = `dev-ver-pmtype-${type.code}`
    await put("prevention_permit_types", {
      id: permitTypeIds[type.code],
      code: type.code,
      name: type.name,
      description: type.description,
      requires_isolation: type.requiresIsolation,
      requires_measurement: type.requiresMeasurement,
      requires_jsa: type.requiresJsa,
      requires_crew_acknowledgement: type.requiresCrewAcknowledgement,
      measurement_validity_minutes: type.measurementValidityMinutes,
      max_duration_hours: type.maxDurationHours,
      legal_basis: type.legalBasis,
      category: type.category,
      minimum_controls: json([...type.minimumControls]),
      created_by_user_id: prev,
    })
  }
  const permits = [
    ["ALT", "draft"], ["CAL", "pending_approval"], ["ECF", "approved"], ["LOTO", "active"], ["IZA", "suspended"],
    ["ALT", "closed"], ["CAL", "rejected"],
  ] as const
  for (const [index, [code, status]] of permits.entries()) {
    const submitted = status !== "draft"
    const approved = ["approved", "active", "suspended", "closed"].includes(status)
    const activated = ["active", "suspended", "closed"].includes(status)
    await put("prevention_work_permits", {
      id: `dev-ver-permit-${index + 1}`,
      code: `PT-VER-${String(index + 1).padStart(4, "0")}`,
      permit_type_id: permitTypeIds[code],
      worksite_id: site.id,
      task_description: `Trabajo de demostración (${code}, ${status}).`,
      location: "Patio de la faena",
      supervisor_user_id: prevFaena,
      planned_start_at: at(2),
      planned_end_at: at(-1),
      status,
      requested_by_user_id: prevFaena,
      created_at: at(4),
      updated_at: at(1),
      ...(submitted && { submitted_at: at(3) }),
      ...(approved && { approved_by_user_id: prev, approved_at: at(3) }),
      ...(activated && { activated_by_user_id: prevFaena, activated_at: at(2) }),
      ...(status === "suspended" && { suspended_by_user_id: prevFaena, suspended_at: at(1), suspension_reason: "Viento sobre el límite de trabajo." }),
      ...(status === "closed" && { closed_by_user_id: prevFaena, closed_at: at(1), closure_summary: "Trabajo terminado sin novedades." }),
      ...(status === "rejected" && { rejection_reason: "Falta el extintor en el punto de trabajo." }),
    })
  }

  /* ── Plantillas de inspección: EPP de ~60 filas y una oficial con fuente ── */
  const extraEpp = ["Arnés de seguridad", "Cabo de vida", "Respirador", "Filtros del respirador", "Careta facial", "Delantal de cuero",
    "Polainas", "Botas de goma", "Traje de agua", "Protector solar", "Mascarilla", "Tapones auditivos", "Antiparras",
    "Guantes de cuero", "Guantes de nitrilo", "Casaca de agua", "Buzo de soldador", "Zapatos dieléctricos", "Barbiquejo", "Rodilleras"]
  const eppSnapshot = {
    ...INSPECCION_EPP,
    sections: INSPECCION_EPP.sections.map((section) =>
      section.id === EPP_USE_SECTION_ID
        ? {
            ...section,
            items: [
              ...section.items,
              ...extraEpp.flatMap((label) => eppMatrixRow(`epp_${label.toLowerCase().replace(/[^a-z]+/g, "_")}`, label, "grave")),
            ],
          }
        : section,
    ),
  }
  await put("prevention_inspection_templates", {
    id: "dev-ver-insptpl-epp",
    code: INSPECCION_EPP.code,
    version_label: "VER",
    name: `${INSPECCION_EPP.title} (matriz completa)`,
    kind: "inspection",
    source_definition_code: INSPECCION_EPP.code,
    definition_snapshot: json(eppSnapshot),
    content_hash: sha(eppSnapshot),
    status: "approved",
    author_user_id: prev,
    approved_by_user_id: prev,
    approved_at: at(30),
  })
  const [sourceVersion] = await sql<{ id: string }[]>`select id from sst_document_versions order by id limit 1`
  if (sourceVersion) {
    const officialSnapshot = INSPECCION_EXTINTORES as unknown as Record<string, unknown>
    await put("prevention_inspection_templates", {
      id: "dev-ver-insptpl-oficial",
      code: INSPECCION_EXTINTORES.code,
      version_label: "OFICIAL",
      name: `${INSPECCION_EXTINTORES.title} (formato oficial)`,
      kind: "inspection",
      source_definition_code: INSPECCION_EXTINTORES.code,
      definition_snapshot: json(officialSnapshot),
      content_hash: sha(officialSnapshot),
      status: "approved",
      author_user_id: prev,
      approved_by_user_id: prev,
      approved_at: at(30),
      provenance_kind: "official_document",
      source_document_version_id: sourceVersion.id,
      source_snapshot: json({ documento: sourceVersion.id, origen: "dev-seed" }),
    })
  } else {
    notes.push("Sin versiones de documento SST: no se sembró la plantilla oficial con fuente.")
  }

  /* ── Reuniones del comité paritario en cada estado ─────────────────────── */
  const [committee] = await sql<{ id: string }[]>`select id from prevention_committees where status = 'active' order by id limit 1`
  if (committee) {
    const meetings = [
      { key: "cerrada", status: "closed", type: "ordinary" },
      { key: "anulada", status: "cancelled", type: "ordinary" },
      { key: "extraordinaria", status: "scheduled", type: "extraordinary" },
      { key: "agendada", status: "scheduled", type: "ordinary" },
    ] as const
    for (const [index, meeting] of meetings.entries()) {
      const closed = meeting.status === "closed"
      await put("prevention_committee_meetings", {
        id: `dev-ver-cphs-${meeting.key}`,
        code: `CPHS-VER-${String(index + 1).padStart(4, "0")}`,
        committee_id: committee.id,
        meeting_type: meeting.type,
        scheduled_for: at(closed ? 20 : -7 - index),
        agenda: "Revisión de accidentes del mes y avance del programa anual.",
        status: meeting.status,
        created_by_user_id: prev,
        created_at: at(30),
        updated_at: at(3),
        ...(meeting.type === "extraordinary" && { extraordinary_reason: "Accidente con tiempo perdido en la faena." }),
        ...(closed && {
          held_at: at(20),
          quorum_reached: true,
          closed_by_user_id: prev,
          closed_at: at(20),
          minutes: "Se revisaron los accidentes del mes y se acordaron acciones de seguimiento.",
        }),
        ...(meeting.status === "cancelled" && { cancellation_reason: "Sin quórum por turnos de faena." }),
      })
    }
  }

  /* ── PDTP en revisión (ya hay borrador y activo) ────────────────────────── */
  await put("pdtp_programs", {
    id: "dev-ver-pdtp-revision",
    year: 2028,
    version: 1,
    title: "PDTP 2028 en revisión (verificación)",
    status: "in_review",
    elaborated_by_name: "Prevención (verificación)",
    elaborated_by_title: "Prevencionista",
    review_started_by_user_id: prev,
    review_started_at: at(2),
    created_at: at(10),
    updated_at: at(2),
  })

  /* ── Compras de repuestos por equipo ────────────────────────────────────── */
  if (apply) {
    const [withVehicle] = await sql<{ count: string }[]>`select count(vehicle_id)::text as count from purchase_request_items`
    if (Number(withVehicle?.count ?? 0) < 20) {
      const done = await sql`
        with cand as (
          select i.id, r.worksite_id, row_number() over (partition by r.worksite_id order by i.id) as rn
          from purchase_request_items i join purchase_requests r on r.id = i.request_id
          where i.vehicle_id is null and i.equipment_id is null and i.emergency_resource_id is null and i.work_order_id is null
        ), veh as (
          select id, worksite_id, row_number() over (partition by worksite_id order by id) as rv, count(*) over (partition by worksite_id) as n
          from fuel_vehicles where worksite_id is not null
        )
        update purchase_request_items i set vehicle_id = v.id
        from cand c join veh v on v.worksite_id = c.worksite_id and v.rv = ((c.rn - 1) % v.n) + 1
        where i.id = c.id and c.rn <= 40
        returning i.id`
      inserted += done.length
    }
  }

  notes.push("Sin sembrar: el rechazo de sincronización de mecanico2 es estado de la cola del teléfono (no hay tabla); se provoca desde la app.")
  log(`  verificación: ${inserted} filas insertadas/actualizadas, ${skipped} planificadas`)
  return { domain: "verificacion", inserted, skipped, notes }
}
