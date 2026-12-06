/**
 * Guarda de UIUX-36: en `/admin` había texto e íconos de estado pintados con
 * `--color-warning` base (≈2,5:1 sobre blanco) en vez de `--color-warning-ink`
 * (regla 8 de app/AGENTS.md, WCAG 1.4.3 y 1.4.11). Los archivos citados eran
 * `productos/product-list.tsx` (íconos de advertencia), `productos/familias/
 * epp-family-list.tsx` (texto y punto de advertencia) y `usuarios/
 * user-invite-form-pending.tsx` (ícono del enlace pendiente).
 *
 * El token base puede seguir usándose como fondo o borde; lo que esta prueba
 * prohíbe es que sea el COLOR DE TEXTO (`text-…`).
 */
import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const ADMIN_ROOT = "app/(app)/admin"

const FILES = readdirSync(path.join(ROOT, ADMIN_ROOT), { recursive: true, encoding: "utf8" })
  .map((entry) => `${ADMIN_ROOT}/${entry.split(path.sep).join("/")}`)
  .filter((rel) => rel.endsWith(".tsx") && !rel.endsWith(".test.tsx"))
  .sort()

/**
 * Las tres sintaxis equivalentes del repo: la utilidad de Tailwind
 * (`text-warning`), el token en corchetes (`text-[var(--color-warning)]`) y la
 * forma abreviada del tema (`text-(--color-warning)`). Se excluyen `-ink`,
 * `-tint` y `-line`, que son los tokens legibles o de superficie.
 */
const BASE_AS_TEXT = /\btext-(?:\[var\(--color-warning\)\]|\(--color-warning\)|warning)(?!-)/g

function offenders(relPath: string): string[] {
  return [...readFileSync(path.join(ROOT, relPath), "utf8").matchAll(BASE_AS_TEXT)].map((m) => m[0])
}

const HITS = FILES.flatMap((rel) => offenders(rel).map((hit) => ({ rel, hit })))

describe("--color-warning no se usa como color de texto en Administración (UIUX-36)", () => {
  it("encuentra archivos que escanear (el glob no quedó vacío)", () => {
    expect(FILES.length).toBeGreaterThan(50)
  })

  it("ningún archivo de /admin pinta texto con el token base", () => {
    expect(HITS).toEqual([])
  })

  // Los tres archivos citados por el hallazgo, con la clase concreta que los
  // delataba. Si alguien vuelve a `--color-warning` acá, el caso de arriba
  // falla; esto nombra el síntoma para que el mensaje diga qué mirar.
  it.each([
    "app/(app)/admin/productos/product-list.tsx",
    "app/(app)/admin/productos/familias/epp-family-list.tsx",
    "app/(app)/admin/usuarios/user-invite-form-pending.tsx",
  ])("%s usa el token -ink para el estado", (relPath) => {
    const text = readFileSync(path.join(ROOT, relPath), "utf8")
    expect(text).toMatch(/text-(?:\[var\(--color-warning-ink\)\]|\(--color-warning-ink\)|warning-ink)/)
  })
})
