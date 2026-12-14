import { describe, expect, it } from "vitest"
import { newPersonDraft, validatePersonDrafts, type PersonDraft } from "./incident-people-fields"

/**
 * F75: el sexo se pide al reportar. El cierre del caso lo comprueba (registro del art. 73 DS 44) y pedirlo
 * recién ahí dejaba el caso bloqueado sin que quien reportó lo supiera. El servidor no lo exige.
 */
function draft(overrides: Partial<PersonDraft>): PersonDraft {
  return { ...newPersonDraft("Constructora X"), name: "Rosa Díaz", ...overrides }
}

describe("validatePersonDrafts — sexo obligatorio al reportar (F75)", () => {
  it("quien viene del padrón sin sexo registrado debe declararlo", () => {
    expect(validatePersonDrafts([draft({ mode: "worker", workerId: "wk-2", sex: "" })])).toMatch(/Persona 1: indica el sexo/)
  })

  it("un tercero sin sexo debe declararlo", () => {
    expect(validatePersonDrafts([draft({ mode: "third", sex: "" })])).toMatch(/Persona 1: indica el sexo/)
  })

  it("con el sexo (copiado del padrón o declarado) no falta nada", () => {
    expect(validatePersonDrafts([draft({ mode: "worker", workerId: "wk-1", sex: "female" })])).toBeNull()
    expect(validatePersonDrafts([draft({ mode: "third", sex: "other" })])).toBeNull()
  })

  it("una persona ya registrada sin sexo (datos anteriores) no bloquea corregir a las demás", () => {
    expect(validatePersonDrafts([draft({ mode: "third", personId: "p-1", sex: "" })])).toBeNull()
  })

  it("dice qué persona es la que falta", () => {
    const ok = draft({ mode: "third", sex: "male" })
    expect(validatePersonDrafts([ok, draft({ mode: "third", sex: "" })])).toMatch(/Persona 2: indica el sexo/)
  })
})
