import { describe, expect, it } from "vitest"
import { diffPermissions, permissionDiffNeedsConfirmation, summarizePermissionDiff } from "./permission-diff"

describe("diff de permisos de un rol (UIUX-67)", () => {
  it("lista los permisos añadidos y quitados", () => {
    expect(diffPermissions(["a", "b"], new Set(["b", "c"]))).toEqual({ added: ["c"], removed: ["a"] })
  })
  it("no hay delta cuando la selección no cambió", () => {
    expect(diffPermissions(["a"], new Set(["a"]))).toEqual({ added: [], removed: [] })
  })
  it("dice a cuántas personas afecta y qué cambia", () => {
    expect(summarizePermissionDiff(4, { added: ["a", "b"], removed: ["c"] }))
      .toBe("4 usuarios tienen este rol · +2 permisos · −1 permiso")
    expect(summarizePermissionDiff(1, { added: [], removed: [] }))
      .toBe("1 usuario tiene este rol")
  })
  it("pide confirmación al quitar permisos o al conceder administración", () => {
    const names = { a: "admin:roles", b: "warehouse:view" }
    expect(permissionDiffNeedsConfirmation({ added: [], removed: ["b"] }, names)).toBe(true)
    expect(permissionDiffNeedsConfirmation({ added: ["a"], removed: [] }, names)).toBe(true)
    expect(permissionDiffNeedsConfirmation({ added: ["b"], removed: [] }, names)).toBe(false)
  })
})
