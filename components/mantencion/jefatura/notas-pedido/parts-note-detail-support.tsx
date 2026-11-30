import { render, screen, within } from "@testing-library/react"
import { vi } from "vitest"
import { noteDetail } from "./notas-pedido-fixtures"
import { PartsNoteDetailView } from "./parts-note-detail"

/*
 * Helpers comunes de los tests de la ficha de la nota (`parts-note-detail-*.test.tsx` y
 * `note-header-actions.test.tsx`). Los `vi.mock` de acciones, router y toast viven en cada
 * archivo de test: se izan por archivo y comparten un `vi.hoisted` con sus mismos nombres.
 */

export const BUY = "/solicitudes/nueva?tipo=repuestos&np=n1"
/** Las filas de línea (no los renglones de compras que anidan dentro). */
export const lineItems = () => {
  const list = screen.getByRole("list", { name: "Líneas de la nota" })
  return within(list).getAllByRole("listitem").filter((item) => item.parentElement === list)
}

export function view(overrides: Partial<React.ComponentProps<typeof PartsNoteDetailView>> = {}) {
  return render(<PartsNoteDetailView note={noteDetail()} buyHref={BUY} canOpenWorkOrder canOpenRequests canOpenOrders canOpenBodega={false} {...overrides} />)
}

// El selector de repuesto (Radix) desplaza la opción activa; jsdom no implementa `scrollIntoView`.
Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, writable: true, value: vi.fn() })
