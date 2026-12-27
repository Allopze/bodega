"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useOperation } from "@/lib/hooks/use-operation"
import { cancelMyAbsenceAction } from "../actions"
import { MI_BUTTON } from "./mi-screen"

export function WithdrawButton({ absenceId, version }: { absenceId: string; version: number }) {
  const [open, setOpen] = React.useState(false)
  const op = useOperation({ feedback: "toast" })
  return (
    <>
      <Button type="button" variant="ghost-danger" size="lg" className={MI_BUTTON} loading={op.pending} onClick={() => setOpen(true)}>
        Retirar la solicitud
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Retirar la solicitud"
        description="Nadie la va a resolver. Si la necesitas, tienes que pedirla de nuevo."
        confirmLabel="Retirar"
        cancelLabel="No, dejarla"
        variant="destructive"
        onConfirm={() => {
          setOpen(false)
          op.run(() => cancelMyAbsenceAction({ absenceId, expectedVersion: version }))
        }}
      />
    </>
  )
}
