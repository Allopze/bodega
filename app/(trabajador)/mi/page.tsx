import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { isSelfServiceOnly } from "@/lib/auth/field-landing"
import { absencePeriod, daysText, formatDays } from "@/lib/hr/format"
import { getMyHrHome, type MyHrHome } from "@/lib/services/hr/absences"
import { cn, pluralize, todayInChile } from "@/lib/utils"
import { InstallCard } from "./_components/install-card"
import { MI_BUTTON, MiCard, MiLink, MiScreen } from "./_components/mi-screen"
import { requireMi } from "./_components/mi-session"
import { PushCard } from "./_components/push-card"
import { SignOutButton } from "./_components/sign-out-button"

export default async function MiPage() {
  const { session, actor } = await requireMi()
  const home = await getMyHrHome(actor)
  const open = home.state === "abierto"

  return (
    <MiScreen title={home.workerName ?? actor.name} subtitle={home.worksiteName} aside={<SignOutButton />}>
      {home.state === "sin_ficha" && (
        <Callout tone="info" title="Todavía no tienes tu ficha de Recursos Humanos">
          Por eso no podemos mostrar tus vacaciones. Avisa a Recursos Humanos para que la deje lista.
        </Callout>
      )}
      {home.state === "ya_no_trabaja" && (
        <Callout tone="info" title="Tu contrato con la empresa terminó">
          Aquí siguen tus documentos. Para cualquier otra cosa, habla con Recursos Humanos.
        </Callout>
      )}
      {home.state === "faena_no_abierta" && (
        <Callout tone="info" title="Tu faena todavía no pide por aquí">
          Tus vacaciones y permisos se siguen pidiendo como siempre. Pregunta a tu jefatura o a Recursos Humanos.
        </Callout>
      )}

      {open && <InstallCard />}
      {open && <PushCard prompt />}

      {open && <Balance home={home} />}

      {open && (
        <Button asChild size="lg" className={cn(MI_BUTTON, "min-h-14 pointer-coarse:min-h-14")}>
          <Link href="/mi/pedir">Pedir vacaciones o permiso</Link>
        </Button>
      )}

      {open && home.next && (
        <MiLink
          href={`/mi/solicitudes/${home.next.id}`}
          title={`${home.next.startsOn <= todayInChile() ? "Hoy" : "Próxima"}: ${home.next.label}`}
          detail={absencePeriod(home.next)}
        />
      )}

      <nav aria-label="Mis accesos" className="flex flex-col gap-2">
        {home.isManager && (
          <MiLink
            href="/mi/equipo"
            title="Mi equipo"
            detail={home.pendingTeam > 0 ? `${home.pendingTeam} ${pluralize(home.pendingTeam, "solicitud", "solicitudes")} por resolver` : "Quién está y quién no"}
          />
        )}
        {open && (
          <MiLink
            href="/mi/solicitudes"
            title="Mis solicitudes"
            detail={home.pendingMine > 0 ? `${home.pendingMine} sin resolver` : null}
          />
        )}
        {home.state !== "sin_ficha" && <MiLink href="/mi/documentos" title="Mis documentos" />}
        {(open || home.state === "faena_no_abierta") && <MiLink href="/mi/datos" title="Mis datos" />}
      </nav>

      {!isSelfServiceOnly(session) && (
        <Button asChild variant="secondary" size="lg" className={MI_BUTTON}>
          <Link href="/dashboard">Ir a la plataforma</Link>
        </Button>
      )}
    </MiScreen>
  )
}

function Balance({ home }: { home: MyHrHome }) {
  const balance = home.balance
  if (!balance?.known) {
    return (
      <MiCard>
        <p className="text-lg font-semibold text-(--color-text)">Falta tu saldo de vacaciones</p>
        <p className="mt-1 text-sm text-(--color-text-muted)">Pide a Recursos Humanos que lo cargue. Mientras tanto igual puedes pedir.</p>
      </MiCard>
    )
  }
  return (
    <MiCard>
      <p className="text-(--color-text)">
        <span className="block font-display text-4xl font-semibold tabular-nums">{formatDays(balance.total)}</span>
        <span className="text-base">{pluralize(balance.total, "día")} de vacaciones</span>
      </p>
      {balance.progressive.available !== 0 && (
        <p className="mt-2 text-sm text-(--color-text-muted)">
          {formatDays(balance.normal.available)} normales y {formatDays(balance.progressive.available)} progresivos
        </p>
      )}
      {balance.pending > 0 && (
        <p className="mt-2 text-sm text-(--color-text-muted)">Tienes {daysText(balance.pending)} {pluralize(balance.pending, "pedido")} sin resolver.</p>
      )}
    </MiCard>
  )
}
