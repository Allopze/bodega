// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { readClientSubmissionId } from "@/lib/services/client-submission"
import { useClientSubmissionId } from "./use-client-submission-id"

function stamped(submission: ReturnType<typeof useClientSubmissionId>): string {
  const formData = new FormData()
  submission.stamp(formData)
  return String(formData.get("clientSubmissionId"))
}

describe("useClientSubmissionId", () => {
  it("repite el mismo id en cada reintento hasta que se confirma, y después cambia", () => {
    const { result, rerender } = renderHook(() => useClientSubmissionId())
    const first = stamped(result.current)
    rerender()
    expect(stamped(result.current)).toBe(first)

    result.current.rotate()
    const next = stamped(result.current)
    expect(next).not.toBe(first)
  })

  it("el id tiene la forma que acepta el servidor", () => {
    const { result } = renderHook(() => useClientSubmissionId())
    const id = stamped(result.current)
    expect(readClientSubmissionId(id)).toBe(id)
  })

  it("cada formulario montado tiene su propio id", () => {
    const a = renderHook(() => useClientSubmissionId())
    const b = renderHook(() => useClientSubmissionId())
    expect(stamped(a.result.current)).not.toBe(stamped(b.result.current))
  })
})

describe("useClientSubmissionId peek/adopt", () => {
  it("peek es null hasta estampar; adopt retoma el id de un borrador y rotate lo suelta", () => {
    const { result } = renderHook(() => useClientSubmissionId())
    expect(result.current.peek()).toBeNull()
    result.current.adopt("abcdefghij1234567890")
    expect(stamped(result.current)).toBe("abcdefghij1234567890")
    expect(result.current.peek()).toBe("abcdefghij1234567890")
    result.current.rotate()
    expect(result.current.peek()).toBeNull()
  })

  it("adopt ignora un id malformado y no pisa el que ya está en uso", () => {
    const { result } = renderHook(() => useClientSubmissionId())
    result.current.adopt("'; drop")
    expect(result.current.peek()).toBeNull()
    const first = stamped(result.current)
    result.current.adopt("abcdefghij1234567890")
    expect(result.current.peek()).toBe(first)
  })
})

describe("readClientSubmissionId", () => {
  it("descarta lo que no tiene la forma esperada", () => {
    expect(readClientSubmissionId(null)).toBeNull()
    expect(readClientSubmissionId("corto")).toBeNull()
    expect(readClientSubmissionId("x".repeat(65))).toBeNull()
    expect(readClientSubmissionId("'; drop table receipts --")).toBeNull()
  })
})
