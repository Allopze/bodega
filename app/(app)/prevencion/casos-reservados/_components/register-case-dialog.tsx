"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { CaseForm } from "./case-form"

/** «Registrar denuncia recibida»: para quien investiga, cuando la denuncia llegó por otro canal. */
export function RegisterCaseDialog({ worksites, today }: { worksites: Array<{ id: string; name: string }>; today: string }) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const done = React.useCallback(() => {
    setOpen(false)
    router.refresh()
  }, [router])

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)} disabled={worksites.length === 0}>
        Registrar denuncia recibida
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar denuncia recibida</DialogTitle>
            <DialogDescription>Para una denuncia que llegó en persona, por correo o por teléfono. Queda cifrada y con sus plazos desde la fecha de recepción.</DialogDescription>
          </DialogHeader>
          {open && <CaseForm mode="manual" worksites={worksites} today={today} onDone={done} />}
        </DialogContent>
      </Dialog>
    </>
  )
}
