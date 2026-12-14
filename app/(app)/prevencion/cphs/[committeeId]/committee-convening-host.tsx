"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { toast } from "@/lib/toast"
import { conveningSentence, type MeetingConveningView } from "./committee-convening"

const ConveningContext = React.createContext<((view: MeetingConveningView) => void) | null>(null)

/**
 * Dónde se dice a quién se avisó de la convocatoria (PV-9b, D9). Vive en la ficha del comité y no dentro del cuadro de
 * «Convocar sesión»: al convocar la primera sesión o resolver una sugerencia, el botón que abrió el cuadro desaparece de
 * la página y se llevaría consigo el resultado.
 */
export function ConveningResultHost({ children }: { children: React.ReactNode }) {
  const [view, setView] = React.useState<MeetingConveningView | null>(null)
  return (
    <ConveningContext.Provider value={setView}>
      {children}
      <Dialog open={view !== null} onOpenChange={(open) => { if (!open) setView(null) }}>
        <DialogContent>
          {view && (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>Sesión convocada</DialogTitle>
                <DialogDescription>{conveningSentence(view)}</DialogDescription>
              </DialogHeader>
              {view.withoutAccount.length > 0 && (
                <div className="space-y-1">
                  <p className="text-sm font-medium">Sin cuenta o sin acceso al comité ({view.withoutAccount.length})</p>
                  <ul className="list-disc space-y-0.5 pl-5 text-sm">
                    {view.withoutAccount.map((name) => <li key={name}>{name}</li>)}
                  </ul>
                </div>
              )}
              <DialogFooter><Button type="button" className="min-h-11 sm:min-h-0" onClick={() => setView(null)}>Listo</Button></DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </ConveningContext.Provider>
  )
}

/** Informa el resultado de una convocatoria. Sin anfitrión en la página, cae a un aviso. */
export function useReportConvening(): (view: MeetingConveningView) => void {
  const host = React.useContext(ConveningContext)
  return React.useCallback((view) => {
    if (host) host(view)
    else toast.success(conveningSentence(view))
  }, [host])
}
