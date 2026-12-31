import { getMyProfile } from "@/lib/services/hr/people"
import { formatDate } from "@/lib/utils"
import { ContactForm } from "../_components/contact-form"
import { MiCard, MiScreen } from "../_components/mi-screen"
import { PushCard } from "../_components/push-card"
import { requireMi } from "../_components/mi-session"

export default async function DatosPage() {
  const { session, actor } = await requireMi(["abierto", "faena_no_abierta"])
  const profile = await getMyProfile(actor)
  // No siempre son el mismo (`followingAccount`): quien pidió el cambio probaría entrar con el nuevo.
  const entersWith = session.user.email?.toLowerCase() === profile.personalEmail?.toLowerCase() ? null : session.user.email
  const facts = [
    ["Nombre", profile.name],
    ["RUT", profile.rut],
    ["Cargo", profile.positionName],
    ["Faena", profile.worksiteName],
    ["Jefatura", profile.managerName],
    ["Ingreso", profile.hiredOn ? formatDate(profile.hiredOn) : null],
  ] as const

  return (
    <MiScreen title="Mis datos" back="/mi">
      <MiCard title="Tu ficha">
        <dl className="flex flex-col gap-2 text-sm">
          {facts.map(([term, value]) => (
            <div key={term} className="flex justify-between gap-3">
              <dt className="text-(--color-text-muted)">{term}</dt>
              <dd className="min-w-0 text-right break-words text-(--color-text)">{value ?? "Sin dato"}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm text-(--color-text-muted)">Si algo está mal, avisa a Recursos Humanos.</p>
      </MiCard>

      <MiCard title="Contacto">
        <p className="text-sm text-(--color-text-muted)">Correo personal</p>
        <p className="text-sm break-all text-(--color-text)">{profile.personalEmail ?? "Sin dato"}</p>
        <p className="mt-1 mb-4 text-sm break-words text-(--color-text-muted)">
          Lo cambia Recursos Humanos. {entersWith ? `Para entrar usas ${entersWith}.` : "También lo usas para entrar."}
        </p>
        <ContactForm
          version={profile.version}
          contact={{ mobile: profile.mobile, phone: profile.phone, address: profile.address, commune: profile.commune }}
        />
      </MiCard>

      <PushCard />
    </MiScreen>
  )
}
