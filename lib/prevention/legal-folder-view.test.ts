import { describe, expect, it } from "vitest"
import {
  folderStatusByDate,
  folderStatusFromItemState,
  legalEvidenceRef,
  parseFolderMandante,
  parseLegalEvidenceRef,
  summarizeFolder,
  MANDANTE_OFF_PLATFORM,
  FOLDER_ZIP_EXCLUDED_DOMAINS,
  type FolderExigency,
} from "./legal-folder"

const exigency = (status: FolderExigency["status"]): FolderExigency => ({
  key: status, label: status, basis: "", origin: "fiscalizacion", status, detail: null, document: null, href: null,
})

describe("carpeta para fiscalización (GOB-05)", () => {
  it("el resumen no cuenta lo no verificable como cumplido ni incumplido", () => {
    const summary = summarizeFolder([exigency("vigente"), exigency("vencida"), exigency("falta"), exigency("fuera_plataforma"), exigency("sin_acceso")])
    expect(summary).toMatchObject({ total: 5, verifiable: 3, vigente: 1, vencida: 1, falta: 1, fuera_plataforma: 1, sin_acceso: 1 })
  })

  it("traduce el estado de la carpeta N°19", () => {
    expect(folderStatusFromItemState("vigente").status).toBe("vigente")
    expect(folderStatusFromItemState("desactualizado").status).toBe("vencida")
    expect(folderStatusFromItemState("vencido").status).toBe("vencida")
    expect(folderStatusFromItemState("en_tramite").status).toBe("falta")
    expect(folderStatusFromItemState("falta").status).toBe("falta")
  })

  it("estado por fecha", () => {
    expect(folderStatusByDate({ date: null, today: "2026-12-09" })).toBe("falta")
    expect(folderStatusByDate({ date: "2026-01-01", dueOn: "2026-06-01", today: "2026-12-09" })).toBe("vencida")
    expect(folderStatusByDate({ date: "2026-01-01", dueOn: "2027-06-01", today: "2026-12-09" })).toBe("vigente")
  })

  it("sólo reconoce mandantes conocidos y deja lo propio del mandante fuera de la plataforma", () => {
    expect(parseFolderMandante("arauco")).toBe("arauco")
    expect(parseFolderMandante("otro")).toBeNull()
    expect(parseFolderMandante(null)).toBeNull()
    expect(MANDANTE_OFF_PLATFORM.length).toBeGreaterThan(0)
  })

  it("el ZIP nunca incluye dominios sensibles", () => {
    for (const domain of ["salud", "karin", "alcotest", "firmas"]) expect(FOLDER_ZIP_EXCLUDED_DOMAINS).toContain(domain)
  })
})

describe("evidencia de requisitos legales (GOB-13)", () => {
  it("referencia a un documento y la reconoce al leerla", () => {
    expect(parseLegalEvidenceRef(legalEvidenceRef("abc"))).toEqual({ kind: "document", documentId: "abc" })
  })
  it("el texto antiguo sigue siendo texto y lo vacío no es evidencia", () => {
    expect(parseLegalEvidenceRef("Informe 2025")).toEqual({ kind: "text", text: "Informe 2025" })
    expect(parseLegalEvidenceRef("  ")).toEqual({ kind: "none" })
    expect(parseLegalEvidenceRef("doc:")).toEqual({ kind: "text", text: "doc:" })
  })
})
