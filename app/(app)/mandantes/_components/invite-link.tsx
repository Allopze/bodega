import { Callout } from "@/components/ui/callout"
import { CopyButton } from "@/components/ui/copy-button"

/** El correo no salió: el enlace se manda a mano. Quien lo abra crea la clave de esa cuenta. */
export function InviteLink({ url }: { url: string }) {
  return (
    <Callout tone="warning" title="El correo no salió">
      <p>Copia el enlace y mándaselo sólo a esa persona: con él se crea la contraseña de su cuenta.</p>
      <div className="mt-3 flex items-start gap-2">
        <code className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 font-mono text-xs break-all text-[var(--color-text)]">{url}</code>
        <CopyButton value={url} label="Copiar enlace" size="sm" />
      </div>
    </Callout>
  )
}
