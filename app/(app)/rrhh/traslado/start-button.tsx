"use client"

import { Button } from "@/components/ui/button"
import { useOperation } from "@/lib/hooks/use-operation"
import type { HrTransferMode } from "@/lib/integrations/talana/hr/hr-transfer"
import { toast } from "@/lib/toast"
import { startTransferAction } from "./actions"

/** Si parte, la página avisa que está leyendo Talana: aquí sólo se dice por qué no partió. */
export function useStartTransfer() {
  const op = useOperation()
  return {
    pending: op.pending,
    start: (mode: HrTransferMode) => op.run(() => startTransferAction(mode), () => {}, (result) => toast.error(result.message ?? "No se pudo partir.")),
  }
}

export function StartButton({ mode, disabled }: { mode: HrTransferMode; disabled: boolean }) {
  const { pending, start } = useStartTransfer()
  return (
    <Button type="button" size="sm" loading={pending} disabled={disabled || pending} onClick={() => start(mode)}>
      {mode === "apply" ? "Aplicar ahora" : "Simular ahora"}
    </Button>
  )
}
