/**
 * La línea de tiempo del incidente y su Excel mostraban los códigos internos
 * («reported», «inicio → reported», «employee»). Cada valor que admiten los CHECK de
 * `prevention_incident_history.change_type` y `prevention_incident_people.relationship_type`
 * debe tener su texto en español.
 */
import { describe, expect, it } from "vitest"
import {
  INCIDENT_STATUS_LABELS,
  incidentChangeLabel,
  incidentRelationshipLabel,
  incidentStatusLabel,
} from "@/lib/prevention/incidents"

const CHANGE_TYPES = [
  "reported", "status", "triage", "immediate_measures", "person", "notification",
  "investigation", "evidence", "capa", "restart", "closure", "import", "correction",
]
const RELATIONSHIP_TYPES = ["employee", "contractor", "subcontractor", "visitor", "third_party"]

describe("etiquetas del incidente", () => {
  it.each(CHANGE_TYPES)("el cambio «%s» tiene texto propio", (changeType) => {
    const label = incidentChangeLabel(changeType)
    expect(label).not.toBe(changeType)
    expect(label).not.toMatch(/_/)
  })

  it.each(RELATIONSHIP_TYPES)("la relación «%s» tiene texto propio", (relationship) => {
    expect(incidentRelationshipLabel(relationship)).not.toBe(relationship)
  })

  it("los estados usan las mismas etiquetas que la insignia", () => {
    for (const [status, label] of Object.entries(INCIDENT_STATUS_LABELS)) {
      expect(incidentStatusLabel(status)).toBe(label)
    }
  })

  it("un valor nuevo sin etiqueta se muestra legible en vez de romper", () => {
    expect(incidentChangeLabel("nuevo_tipo")).toBe("nuevo tipo")
    expect(incidentStatusLabel("otro")).toBe("otro")
  })
})
