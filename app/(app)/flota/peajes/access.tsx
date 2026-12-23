"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { SettingsKeyringCallout } from "@/components/admin/secret-setting-field"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { Switch } from "@/components/ui/switch"
import { operators } from "@/lib/fleet/tolls/options"
import type { TollSettingsStatus } from "@/lib/fleet/tolls/settings"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { keptValues } from "@/lib/validation/action-values"
import { configureTolls, setTollAuto } from "./actions"

/** Usuarios y claves de los portales. Se escriben, nunca se muestran: la página sólo sabe cuáles están. */
export function PortalAccess({ status }: { status: TollSettingsStatus }) {
  const router = useRouter()
  const [account, setAccount] = useState("")
  const [state, action, pending, , done] = useFormAction(configureTolls, { keep: ["user"] })
  const kept = keptValues(state)
  const auto = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  const saved = new Set(status.accounts)
  const missing = Object.entries(operators).filter(([key]) => !saved.has(key))
  return (
    <section className="space-y-3 border-b pb-4">
      <h2 className="font-semibold">Acceso a los portales</h2>
      {!status.canStoreSecrets && <SettingsKeyringCallout />}
      <p className="text-sm text-muted-foreground">
        La plataforma entra a cada portal con estos datos y trae los cobros. Se guardan cifrados y no se vuelven a mostrar.{" "}
        {missing.length === 0
          ? "Las " + saved.size + " concesionarias tienen acceso."
          : "Sin acceso: " + missing.map(([, [name]]) => name).join(", ") + "."}
      </p>
      <form action={action} className="space-y-3">
        <input type="hidden" name="kind" value="account" />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Concesionaria" htmlFor="account">
            <OptionSelect
              id="account"
              name="account"
              options={Object.entries(operators).map(([value, [name]]) => ({
                value,
                label: saved.has(value) ? name + " · con acceso" : name,
              }))}
              value={account}
              onValueChange={setAccount}
              placeholder="Selecciona la concesionaria"
            />
          </Field>
          <Field label="Usuario" htmlFor="tollUser" helper="Como se escribe en el portal; casi siempre el RUT.">
            <Input id="tollUser" name="user" defaultValue={kept("user")} autoComplete="off" disabled={!status.canStoreSecrets} />
          </Field>
          <Field label="Clave" htmlFor="tollPassword">
            <Input id="tollPassword" name="password" type="password" autoComplete="new-password" disabled={!status.canStoreSecrets} />
          </Field>
        </div>
        {saved.has(account) && <Checkbox id="tollClear" name="clear" value="on" label="Borrar el acceso guardado" />}
        {!state.ok && state.message && <p role="alert">{state.message}</p>}
        <SubmitButton label="Guardar acceso" pending={pending} done={done} />
      </form>
      <div className="flex items-start gap-3">
        <Switch
          checked={status.auto}
          disabled={auto.pending}
          onCheckedChange={(on) => auto.run(() => setTollAuto(on))}
          label="Consultar los portales cada mes"
        />
        <div className="text-sm">
          <p className="font-medium">Consultar los portales cada mes</p>
          <p className="text-muted-foreground">
            Desde el día 2 pide el mes anterior una vez al día, hasta cerrarlo. Tras tres fallas seguidas de una cuenta espera
            a que alguien la revise.
          </p>
        </div>
      </div>
      <Mailbox status={status} />
    </section>
  )
}

function Mailbox({ status }: { status: TollSettingsStatus }) {
  const [state, action, pending, , done] = useFormAction(configureTolls, { keep: ["host", "port", "user"] })
  const kept = keptValues(state)
  const { mailbox } = status
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">
        Buzón de los códigos de ingreso · {mailbox.password ? mailbox.user : "Sin configurar"}
      </summary>
      <form action={action} className="mt-3 space-y-3">
        <input type="hidden" name="kind" value="mailbox" />
        <p className="text-sm text-muted-foreground">
          Puente Industrial envía un código por correo en cada ingreso. La plataforma lo lee de este buzón.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Servidor IMAP" htmlFor="mailHost">
            <Input id="mailHost" name="host" required defaultValue={kept("host") ?? mailbox.host} autoComplete="off" />
          </Field>
          <Field label="Puerto" htmlFor="mailPort">
            <Input id="mailPort" name="port" type="number" min={1} max={65535} required defaultValue={kept("port") ?? mailbox.port} />
          </Field>
          <Field label="Correo" htmlFor="mailUser">
            <Input id="mailUser" name="user" type="email" required defaultValue={kept("user") ?? mailbox.user} autoComplete="off" />
          </Field>
          <Field label="Clave del correo" htmlFor="mailPassword" helper={mailbox.password ? "Guardada. Vacío la conserva." : undefined}>
            <Input
              id="mailPassword"
              name="password"
              type="password"
              required={!mailbox.password}
              autoComplete="new-password"
              disabled={!status.canStoreSecrets}
            />
          </Field>
        </div>
        {!state.ok && state.message && <p role="alert">{state.message}</p>}
        <SubmitButton label="Guardar buzón" pending={pending} done={done} />
      </form>
    </details>
  )
}
