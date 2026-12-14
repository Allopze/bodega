// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"
import { useInspectionDraft } from "./use-inspection-draft"
import type { AnswerInfo } from "../_components/types"

const RUN = {
  id: "run-1", version: 1, status: "in_progress", closingResult: null, closingRestrictions: null,
  closingSignatures: null, locationLatitude: null, locationLongitude: null,
}

function mount(answers: AnswerInfo[] = []) {
  return renderHook(() => useInspectionDraft({
    run: RUN, answers, closingAct: null, participants: [], currentUserId: "u1", canExecute: false, statusLabel: "En curso",
  }))
}

const A = { sectionId: "s", itemId: "a" }
const B = { sectionId: "s", itemId: "b" }
const C = { sectionId: "s", itemId: "c" }

beforeEach(() => localStorage.clear())

describe("«Todo conforme» (conformMany / undoBulk)", () => {
  it("fillMany sube la revisión una sola vez", () => {
    const { result } = mount()
    const before = result.current.revision
    act(() => result.current.fillMany([{ ...A, patch: { result: "conforming" } }, { ...B, patch: { result: "conforming" } }]))
    expect(result.current.revision).toBe(before + 1)
  })

  it("rellena sólo lo que sigue sin responder y no pisa lo ya marcado", () => {
    const { result } = mount()
    act(() => result.current.update("s", "b", { result: "non_conforming", comment: "Roto" }))
    act(() => { result.current.conformMany([A, B, C], null) })
    expect(result.current.drafts["s::a"]!.result).toBe("conforming")
    expect(result.current.drafts["s::b"]).toMatchObject({ result: "non_conforming", comment: "Roto" })
    expect(result.current.bulkUndo?.entries).toHaveLength(2)
  })

  it("Deshacer restaura sólo los ítems que nadie cambió después", () => {
    const { result } = mount()
    act(() => { result.current.conformMany([A, B, C], null) })
    act(() => result.current.update("s", "b", { result: "non_conforming" }))
    let restored = 0
    act(() => { restored = result.current.undoBulk() })
    expect(restored).toBe(2)
    expect(result.current.drafts["s::a"]).toBeUndefined()
    expect(result.current.drafts["s::c"]).toBeUndefined()
    expect(result.current.drafts["s::b"]!.result).toBe("non_conforming")
    expect(result.current.bulkUndo).toBeNull()
  })
})
