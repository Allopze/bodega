"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { monthFullLabel } from "@/lib/combustibles/control/view-helpers"
import { useOperation } from "@/lib/hooks/use-operation"
import { clearTollQueue, requestTollQueries, stopTollQuery } from "../actions"
import { operatorName } from "./query-label"

/** Vuelve a leer la página mientras la cola trabaja. Con la pestaña oculta no pide nada. */
export function LiveRefresh({ seconds }: { seconds: number }) {
  const router = useRouter()
  React.useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh()
    }, seconds * 1000)
    return () => clearInterval(timer)
  }, [seconds, router])
  return null
}

function LinkButton({ label, name, action }: { label: string; name?: string; action: Parameters<ReturnType<typeof useOperation>["run"]>[0] }) {
  const op = useOperation({ feedback: "toast" })
  return (
    <Button type="button" variant="link" size="sm" className="px-0 sm:h-auto" loading={op.pending} aria-label={name} onClick={() => op.run(action)}>
      {label}
    </Button>
  )
}

/** Pide un mes de una cuenta desde la grilla. */
export const QueryButton = ({ account, month }: { account: string; month: string }) => (
  <LinkButton
    label="Consultar"
    name={`Consultar ${operatorName(account)}, ${monthFullLabel(month)}`}
    action={() => requestTollQueries({ accounts: [account], from: month, to: month, again: true })}
  />
)
export const StopButton = ({ id }: { id: string }) => <LinkButton label="Detener" name="Detener la consulta en curso" action={() => stopTollQuery(id)} />
export const ClearQueueButton = () => <LinkButton label="Vaciar la cola" action={() => clearTollQueue()} />
