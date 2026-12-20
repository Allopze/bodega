import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach } from "vitest"

afterEach(() => {
  cleanup()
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
