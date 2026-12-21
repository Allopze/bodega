"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"

/** Las pestañas de parámetros contienen campos numéricos y montos con separador de miles. */
export function ParameterNavigation({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [destination, setDestination] = useState<string | null>(null)
  const trigger = useRef<HTMLAnchorElement>(null)

  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function hasEdits() {
      const form = tabs.current?.parentElement?.querySelector("form")
      if (!form || form.hasAttribute("data-discarding")) return false
      return !!form.querySelector('[aria-invalid="true"], [role="alert"]') ||
        Array.from(form.querySelectorAll<HTMLInputElement>('input[name]:not([type="hidden"])')).some(
          (field) => field.type === "checkbox" ? field.checked !== field.defaultChecked
            : field.value !== field.defaultValue || field.validity.badInput,
        )
    }

    function checkEdits(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null
      if (!(link instanceof HTMLAnchorElement) || link.origin !== location.origin ||
          (link.target && link.target !== "_self") || link.hasAttribute("download")) return
      if (tabs.current?.contains(link) && link.getAttribute("aria-current") === "page") {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (link.pathname === location.pathname && link.search === location.search) return
      if (!hasEdits()) return
      event.preventDefault()
      event.stopPropagation()
      trigger.current = link
      setDestination(link.pathname + link.search + link.hash)
    }

    function beforeUnload(event: BeforeUnloadEvent) {
      if (!hasEdits()) return
      event.preventDefault()
      event.returnValue = true
    }

    document.addEventListener("click", checkEdits, true)
    window.addEventListener("beforeunload", beforeUnload)
    return () => {
      document.removeEventListener("click", checkEdits, true)
      window.removeEventListener("beforeunload", beforeUnload)
    }
  }, [])

  return (
    <div ref={tabs}>
      {children}
      <ConfirmDialog
        open={destination !== null}
        onOpenChange={(open) => { if (!open) setDestination(null) }}
        title="¿Salir sin guardar?"
        description="Si sales de esta página, perderás los cambios de este formulario."
        confirmLabel="Descartar y salir"
        cancelLabel="Seguir editando"
        variant="warning"
        returnFocusRef={trigger}
        onConfirm={() => {
          if (destination) router.push(destination)
          setDestination(null)
        }}
      />
    </div>
  )
}
