import { isValidElement, type ReactNode } from "react"
import MantencionPanelPage from "./page"

/**
 * Helpers compartidos por los tests del Panel de mantención (`page*.test.tsx`). No lleva `vi.mock`: cada
 * archivo de test declara los suyos (vi.mock se iza por archivo) y los hoisted que esos mocks usan.
 */

export type Found = { props: Record<string, unknown> }
export function findElement(node: ReactNode, type: unknown): Found | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child as ReactNode, type)
      if (found) return found
    }
    return null
  }
  if (!isValidElement(node)) return null
  if (node.type === type) return node as unknown as Found
  return findElement((node.props as { children?: ReactNode }).children, type)
}

/** Todos los elementos de un tipo dentro del árbol (no sólo el primero), en el orden en que aparecen. */
export function collectElements(node: ReactNode, type: unknown, out: Found[] = []): Found[] {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child as ReactNode, type, out)
    return out
  }
  if (!isValidElement(node)) return out
  if (node.type === type) out.push(node as unknown as Found)
  collectElements((node.props as { children?: ReactNode }).children, type, out)
  return out
}

export const page = (searchParams: Record<string, string> = {}) => MantencionPanelPage({ searchParams: Promise.resolve(searchParams) })
