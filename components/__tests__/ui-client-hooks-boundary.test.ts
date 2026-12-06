import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

/*
 * Un primitivo de `components/ui` sin "use client" puede renderizarse desde una
 * página de servidor. Si llama un hook de cliente, esa página cae al error
 * boundary en tiempo de ejecución («useRef only works in Client Components»), y
 * ni el typecheck ni las pruebas en jsdom lo ven. Pasó con `TableRegion`
 * (auditoría UI/UX 2026-12-03): la ficha de OC mostraba «Algo salió mal».
 * La medición vive ahora en `table-region.tsx`, que sí es de cliente.
 *
 * Sólo componentes (`.tsx`): un módulo `.ts` que define un hook propio
 * (`dialog-focus.ts` y su `useReturnFocus`) sólo se llama desde clientes.
 */
const UI_DIR = path.resolve(__dirname, "../ui")
const CLIENT_HOOK = /\b(?:React\.)?(useState|useEffect|useRef|useLayoutEffect|useReducer|useContext|useTransition|useImperativeHandle|useSyncExternalStore|useActionState|useOptimistic|useFormStatus|useRouter|usePathname|useSearchParams)\s*[<(]/

function withoutComments(source: string) {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
}

describe("components/ui: hooks de cliente sólo con \"use client\"", () => {
  it("ningún primitivo sin \"use client\" llama un hook de cliente", () => {
    const offenders = readdirSync(UI_DIR)
      .filter((file) => file.endsWith(".tsx") && !/\.test\./.test(file))
      .filter((file) => {
        const source = readFileSync(path.join(UI_DIR, file), "utf8")
        if (/^\s*["']use client["']/.test(source)) return false
        return CLIENT_HOOK.test(withoutComments(source))
      })
    expect(offenders).toEqual([])
  })
})
