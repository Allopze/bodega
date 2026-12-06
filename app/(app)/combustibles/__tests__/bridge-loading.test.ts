import { existsSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * UIUX-223: las puentes de URL vieja de Combustible (`/combustibles/vehiculos` y
 * `/combustibles/proveedores-combustible`) son sólo un `redirect()`. Un
 * `loading.tsx` en su carpeta las envuelve en Suspense y la redirección pasa a
 * resolverse dentro del streaming —200 + meta refresh, con un esqueleto de título
 * falso— en vez de responder un 308 (§ `panel-loading.tsx`). El guard impide que
 * alguien vuelva a agregarlo «para que no parpadee».
 */
const BRIDGES = [
  "app/(app)/combustibles/vehiculos",
  "app/(app)/combustibles/proveedores-combustible",
]

describe("puentes de Combustible sin loading.tsx (UIUX-223)", () => {
  for (const bridge of BRIDGES) {
    it(`/${bridge} no tiene un loading.tsx que rompa el redirect`, () => {
      expect(existsSync(join(process.cwd(), bridge, "loading.tsx"))).toBe(false)
    })
  }
})
