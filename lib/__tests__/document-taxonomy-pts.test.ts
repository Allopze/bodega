import { describe, expect, it, vi } from "vitest"

vi.mock("@/db", () => ({ db: {} }))

import { DEFAULT_DOCUMENT_TYPES } from "@/lib/services/prevention-documents/taxonomy"

// GOB-24: el PTS es parte de la información de riesgos del art. 15 DS 44 y se
// difunde con acuse, pero publicar sigue acreditando la N°43 y el acuse no
// acredita ninguna actividad.
describe("tipo de documento PTS", () => {
  const pts = DEFAULT_DOCUMENT_TYPES.find((type) => type.code === "PTS")

  it("exige acuse", () => {
    expect(pts?.requiresAcknowledgment).toBe(true)
  })

  it("sigue acreditando la N°43 al publicar", () => {
    expect(pts?.pdtpActivityNumbers).toEqual([43])
  })

  it("el acuse no acredita otra actividad", () => {
    expect(pts?.pdtpAcknowledgmentActivityNumbers ?? null).toBeNull()
  })
})
