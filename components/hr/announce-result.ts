import type { FormActionState } from "@/lib/hooks/use-form-action"
import { toast } from "@/lib/toast"

/**
 * Si la acción puso la pantalla al día (guardó, u otra persona resolvió la ausencia antes: `data.refreshed`), el formulario
 * puede irse con la vieja, y lo que pasó sale en un aviso. Un rechazo se lee además en el formulario, que puede seguir ahí.
 */
export function announceResult<State extends FormActionState>(result: State): State {
  if (result.message && (result.ok || result.data?.refreshed)) (result.ok ? toast.success : toast.error)(result.message)
  return result
}
