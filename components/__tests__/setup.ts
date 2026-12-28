import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach } from "vitest"

afterEach(() => {
  cleanup()
  // Como al llegar una página: el filtro que una prueba dejó a medias no se suma al de la siguiente
  // (`useUrlNavigation` reconoce lo pedido por la entrada del historial en que se pidió).
  if (typeof window !== "undefined") window.history.replaceState({}, "")
})

// jsdom no trae `matchMedia`. `useReducedMotion` lo tolera, pero recharts y
// otros componentes lo consultan directo: un stub que responde "no coincide",
// salvo `(pointer: fine)`: las pruebas simulan un escritorio, y el foco inicial
// de Dialog/Sheet (`focusInitialTarget`) va al primer campo sólo con puntero
// fino. Una prueba del modo táctil lo reemplaza (`dialog-focus.test.tsx`).
if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: query === "(pointer: fine)",
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}
