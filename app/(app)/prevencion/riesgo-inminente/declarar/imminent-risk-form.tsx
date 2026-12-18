"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Warning } from "@phosphor-icons/react"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Combobox } from "@/components/ui/combobox"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { withHighlight } from "@/lib/navigation/highlight-param"
import { IMMINENT_RISK_HAZARD_MIN, IMMINENT_RISK_STOP_NOTICE, IMMINENT_RISK_VERIFY_NOTE } from "@/lib/prevention/imminent-risk"
import { toLocalInputValue } from "@/lib/utils"
import { declareImminentRiskAction } from "../actions"

interface Props {
  worksites: { id: string; name: string }[]
  vehicles: { id: string; label: string; worksiteId: string }[]
  risks: { id: string; worksiteId: string; label: string }[]
  initialWorksiteId: string
  initialRiskId: string
  /** Quien declara, por defecto también quien interrumpió. */
  defaultName: string
}

/**
 * Formulario corto de «Declarar riesgo grave e inminente», pensado para el
 * teléfono: una columna, controles de 44 px y lo opcional al final. Todo lo que
 * se teclea vive en el estado del componente, así que un fallo de red no lo
 * borra: `useOperation` atrapa el rechazo y el formulario sigue montado.
 */
export function ImminentRiskForm({ worksites, vehicles, risks, initialWorksiteId, initialRiskId, defaultName }: Props) {
  const router = useRouter()
  const operation = useOperation()
  const [worksiteId, setWorksiteId] = React.useState(initialWorksiteId)
  const [hazard, setHazard] = React.useState("")
  const [task, setTask] = React.useState("")
  const [location, setLocation] = React.useState("")
  const [interruptedByName, setInterruptedByName] = React.useState(defaultName)
  const [interruptedAt, setInterruptedAt] = React.useState(() => toLocalInputValue(new Date()))
  const [riskEntryId, setRiskEntryId] = React.useState(initialRiskId)
  const [vehicleId, setVehicleId] = React.useState("")
  // Una clave por formulario abierto: reenviar tras un corte de red no duplica la declaración.
  const [clientKey] = React.useState(() => crypto.randomUUID())

  const worksiteRisks = React.useMemo(() => risks.filter((risk) => risk.worksiteId === worksiteId), [risks, worksiteId])
  const worksiteVehicles = React.useMemo(() => vehicles.filter((vehicle) => vehicle.worksiteId === worksiteId), [vehicles, worksiteId])

  function changeWorksite(value: string) {
    setWorksiteId(value)
    setRiskEntryId("")
    setVehicleId("")
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!worksiteId) { operation.setMessage("Elige la faena.", "error"); return }
    if (hazard.trim().length < IMMINENT_RISK_HAZARD_MIN) { operation.setMessage(`Describe el peligro (mínimo ${IMMINENT_RISK_HAZARD_MIN} caracteres).`, "error"); return }
    if (!interruptedAt) { operation.setMessage("Indica la hora de la interrupción.", "error"); return }
    operation.run(
      () => declareImminentRiskAction({
        worksiteId,
        hazard,
        task: task.trim() || null,
        location: location.trim() || null,
        interruptedByName: interruptedByName.trim() && interruptedByName.trim() !== defaultName ? interruptedByName.trim() : null,
        interruptedAt: new Date(interruptedAt).toISOString(),
        riskEntryId: riskEntryId || null,
        vehicleId: vehicleId || null,
        clientKey,
      }),
      (result) => {
        // La lista llega con la fila del riesgo recién declarado resaltada (`?resaltar=`).
        const eventId = result.data?.eventId
        router.push(typeof eventId === "string" && eventId ? withHighlight("/prevencion/riesgo-inminente", eventId) : "/prevencion/riesgo-inminente")
      },
    )
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Callout tone="danger" role="alert" icon={<Warning size={18} weight="bold" />} title={IMMINENT_RISK_STOP_NOTICE}>
        <p className="text-xs">
          Al declararlo quedan avisados Prevención y la jefatura, se abre la revisión de la MIPER y una acción correctiva, y se
          sugiere una reunión extraordinaria del CPHS. Si nombras un equipo, queda en «No operar». {" "}
          <span className="font-medium">Verificar:</span> {IMMINENT_RISK_VERIFY_NOTE}
        </p>
      </Callout>

      <Field label="Faena" required error={operation.fieldError("worksiteId")}>
        <Select value={worksiteId} onValueChange={changeWorksite}>
          <SelectTrigger><SelectValue placeholder="Elige la faena" /></SelectTrigger>
          <SelectContent>{worksites.map((worksite) => <SelectItem key={worksite.id} value={worksite.id}>{worksite.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>

      <Field label="Peligro" required hint="Qué es lo que puede causar un daño grave e inmediato." error={operation.fieldError("hazard")}>
        <Textarea value={hazard} onChange={(event) => setHazard(event.target.value)} maxLength={2000} rows={3} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Labor" hint="Opcional." error={operation.fieldError("task")}>
          <Input value={task} onChange={(event) => setTask(event.target.value)} maxLength={500} />
        </Field>
        <Field label="Lugar" hint="Opcional." error={operation.fieldError("location")}>
          <Input value={location} onChange={(event) => setLocation(event.target.value)} maxLength={500} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Quién interrumpió la labor" required error={operation.fieldError("interruptedByName")}>
          <Input value={interruptedByName} onChange={(event) => setInterruptedByName(event.target.value)} maxLength={200} />
        </Field>
        <Field label="Hora de la interrupción" required error={operation.fieldError("interruptedAt")}>
          <DateTimePicker value={interruptedAt} max={toLocalInputValue(new Date())} onChange={setInterruptedAt} error={Boolean(operation.fieldError("interruptedAt"))} />
        </Field>
      </div>

      <Field label="Riesgo de la MIPER" hint="Opcional: si ya lo conoces, elígelo. Prevención lo completa si no." error={operation.fieldError("riskEntryId")}>
        <Combobox
          options={worksiteRisks.map((risk) => ({ value: risk.id, label: risk.label }))}
          value={riskEntryId}
          onChange={setRiskEntryId}
          placeholder={worksiteId ? (worksiteRisks.length > 0 ? "Buscar riesgo" : "La faena no tiene MIPER vigente") : "Elige primero la faena"}
          clearLabel="Sin riesgo identificado"
          disabled={!worksiteId || worksiteRisks.length === 0}
        />
      </Field>

      <Field label="Equipo involucrado" hint="Opcional. Un equipo nombrado queda en «No operar» hasta que Inspecciones lo libere." error={operation.fieldError("vehicleId")}>
        <Combobox
          options={worksiteVehicles.map((vehicle) => ({ value: vehicle.id, label: vehicle.label }))}
          value={vehicleId}
          onChange={setVehicleId}
          placeholder={worksiteId ? "Buscar equipo" : "Elige primero la faena"}
          clearLabel="Ningún equipo"
          disabled={!worksiteId}
        />
      </Field>

      <OperationMessage operation={operation} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="destructive" size="lg" disabled={operation.pending} className="w-full sm:w-auto">
          Declarar riesgo grave e inminente
        </Button>
        <Button type="button" variant="ghost" size="lg" onClick={() => router.push("/prevencion/riesgo-inminente")} disabled={operation.pending}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
