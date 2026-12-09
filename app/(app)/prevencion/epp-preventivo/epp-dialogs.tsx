"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { EPP_ENFORCEMENT_LABELS, EPP_REQUIREMENT_SCOPE_LABELS, EPP_REQUIREMENT_INPUT_SCOPES, suggestPositionsForText, type EppPositionOption } from "@/lib/prevention/epp"
import { createEppRequirementAction, updateEppRequirementAction, deactivateEppRequirementAction } from "./actions"
import { Field } from "@/components/ui/field"
import { useOperation } from "@/lib/hooks/use-operation"
import { OperationMessage } from "@/components/prevention/operation-message"

// Misma lista que valida el servidor: el filtro local podía divergir del enum.
const SCOPE_TYPES = EPP_REQUIREMENT_INPUT_SCOPES

interface EppTypeOption { id: string; label: string }
interface FamilyOption { id: string; name: string; eppTypeId: string | null }
export interface HazardOption { id: string; worksiteId: string; label: string }

/** Valores centinela de los selectores: Radix no admite un ítem con valor vacío. */
const NONE = "_none"
const ALL_WORKSITES = "_all"

export function NewRequirementDialog({ eppTypes, families, worksites, allowOrgWideScopes, positions = [], hazards = [] }: {
  eppTypes: EppTypeOption[]
  families: FamilyOption[]
  worksites: { id: string; name: string }[]
  /**
   * `resolveWorksiteScope(session).mode === "all"`. Un requisito global rige en
   * todas las faenas, y uno por cargo sin faena también: el servidor sólo los
   * acepta de quien tiene alcance total (`requireRequirementScope`). Quien ve
   * sólo su faena (FR-13) declara por faena o por cargo DENTRO de su faena.
   */
  allowOrgWideScopes: boolean
  /** PER-08: cargos del catálogo `worker_positions`. */
  positions?: EppPositionOption[]
  /** PER-08: peligros de las MIPER vigentes. */
  hazards?: HazardOption[]
}) {
  const scopeTypes = allowOrgWideScopes ? SCOPE_TYPES : SCOPE_TYPES.filter((type) => type !== "global")
  const defaultScope = scopeTypes[0] ?? "worksite"
  const [open, setOpen] = React.useState(false)
  const [scopeType, setScopeType] = React.useState<string>(defaultScope)
  const [eppTypeId, setEppTypeId] = React.useState(eppTypes[0]?.id ?? "")
  const [enforcement, setEnforcement] = React.useState("warning")
  const [worksiteId, setWorksiteId] = React.useState("")
  const [positionId, setPositionId] = React.useState("")
  const [riskEntryId, setRiskEntryId] = React.useState(NONE)
  const [preferredFamilyId, setPreferredFamilyId] = React.useState(NONE)
  const operation = useOperation()
  const eligibleFamilies = families.filter((family) => family.eppTypeId === eppTypeId)
  // El peligro citado tiene que ser de la faena donde el requisito rige: con una
  // faena elegida sólo se ofrecen los suyos.
  const chosenWorksiteId = worksiteId && worksiteId !== ALL_WORKSITES ? worksiteId : ""
  const eligibleHazards = chosenWorksiteId ? hazards.filter((hazard) => hazard.worksiteId === chosenWorksiteId) : hazards

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => createEppRequirementAction({
      eppTypeId,
      scopeType,
      positionId: scopeType === "position" ? positionId || null : null,
      worksiteId: scopeType === "global" ? null : chosenWorksiteId || null,
      enforcement,
      reason: form.get("reason"),
      riskEntryId: riskEntryId === NONE ? null : riskEntryId,
      preferredFamilyId: preferredFamilyId === NONE ? null : preferredFamilyId,
    }), () => setOpen(false))
  }
  // El diálogo sigue montado tras crear: parte de cero al abrir.
  return (
    <Dialog open={open} onOpenChange={(value) => {
      if (value) {
        setScopeType(defaultScope)
        setEppTypeId(eppTypes[0]?.id ?? "")
        setEnforcement("warning")
        setWorksiteId(allowOrgWideScopes ? "" : worksites.length === 1 ? worksites[0]!.id : "")
        setPositionId("")
        setRiskEntryId(NONE)
        setPreferredFamilyId(NONE)
      }
      setOpen(value)
    }}>
      <DialogTrigger asChild><Button size="sm">Nuevo requisito</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nuevo requisito de EPP obligatorio</DialogTitle>
            <DialogDescription>
              Declara qué tipo de EPP exige un cargo o una faena. La cobertura se compara contra las entregas reales de Bodega.
            </DialogDescription>
          </DialogHeader>
          <Field label="Tipo de EPP">
            <Select value={eppTypeId} onValueChange={setEppTypeId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {eppTypes.map((type) => <SelectItem key={type.id} value={type.id}>{type.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field
              label="Alcance"
              hint={allowOrgWideScopes ? undefined : "Tu alcance es por faena: declaras requisitos para tu faena, por faena o por cargo. Los de toda la organización los declara quien ve todas las faenas."}
            >
              <Select value={scopeType} onValueChange={setScopeType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {scopeTypes.map((type) => <SelectItem key={type} value={type}>{EPP_REQUIREMENT_SCOPE_LABELS[type]}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Exigibilidad" hint="«Exige regularizar» marca la brecha para escalarla a una acción correctiva. No impide asignar la tarea.">
              <Select value={enforcement} onValueChange={setEnforcement}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="warning">{EPP_ENFORCEMENT_LABELS.warning}</SelectItem>
                  <SelectItem value="blocking">{EPP_ENFORCEMENT_LABELS.blocking}</SelectItem>
                </SelectContent>
              </Select>
              <input type="hidden" name="enforcement" value={enforcement} />
            </Field>
          </div>
          {(scopeType === "worksite" || scopeType === "position") && (
            <Field
              label="Faena"
              hint={scopeType === "position" && allowOrgWideScopes ? "Opcional: sin faena el requisito rige para el cargo en todas las faenas." : undefined}
            >
              <Select value={worksiteId} onValueChange={setWorksiteId}>
                <SelectTrigger><SelectValue placeholder="Selecciona faena" /></SelectTrigger>
                <SelectContent>
                  {scopeType === "position" && allowOrgWideScopes && <SelectItem value={ALL_WORKSITES}>Todas las faenas</SelectItem>}
                  {worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <input type="hidden" name="worksiteId" value={worksiteId} />
            </Field>
          )}
          {scopeType === "position" && (
            <Field label="Cargo" hint="Cargo del catálogo de cargos. Aplica a todas las personas con ese cargo, sin depender de cómo esté escrito.">
              <Select searchable value={positionId} onValueChange={setPositionId}>
                <SelectTrigger aria-label="Cargo"><SelectValue placeholder="Busca un cargo" /></SelectTrigger>
                <SelectContent>
                  {positions.map((position) => <SelectItem key={position.id} value={position.id} textValue={[position.name, ...position.aliases].join(" ")}>{position.name}</SelectItem>)}
                  {positions.length === 0 && <SelectItem value="__no-positions" disabled>No hay cargos en el catálogo</SelectItem>}
                </SelectContent>
              </Select>
            </Field>
          )}
          {hazards.length > 0 && (
            <Field label="Peligro de la MIPER que lo exige" hint="Opcional. Peligros de la MIPER vigente; con una faena elegida, sólo los de esa faena.">
              <Select searchable value={riskEntryId} onValueChange={setRiskEntryId}>
                <SelectTrigger aria-label="Peligro de la MIPER"><SelectValue placeholder="Sin peligro citado" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sin peligro citado</SelectItem>
                  {eligibleHazards.map((hazard) => <SelectItem key={hazard.id} value={hazard.id}>{hazard.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          )}
          {eligibleFamilies.length > 0 && (
            <Field label="Familia de producto sugerida" hint="Opcional. Ayuda a Bodega a saber qué entregar.">
              <Select value={preferredFamilyId} onValueChange={setPreferredFamilyId}>
                <SelectTrigger><SelectValue placeholder="Sin sugerir" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sin sugerir</SelectItem>
                  {eligibleFamilies.map((family) => <SelectItem key={family.id} value={family.id}>{family.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field label="Fundamento" hint="Mínimo 10 caracteres. Norma o riesgo que exige este EPP.">
            <Textarea name="reason" required minLength={10} maxLength={2000} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || (scopeType === "position" && !positionId) || ((scopeType === "worksite" || (scopeType === "position" && !allowOrgWideScopes)) && !chosenWorksiteId)}>Crear</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function EditRequirementDialog({ id, currentEnforcement, currentReason, currentRiskEntryId = null, requirementWorksiteId = null, hazards = [] }: {
  id: string
  currentEnforcement: string
  currentReason: string
  /** PER-08: peligro MIPER citado hoy. */
  currentRiskEntryId?: string | null
  requirementWorksiteId?: string | null
  hazards?: HazardOption[]
}) {
  const [open, setOpen] = React.useState(false)
  const [enforcement, setEnforcement] = React.useState(currentEnforcement)
  const [riskEntryId, setRiskEntryId] = React.useState(currentRiskEntryId ?? NONE)
  const operation = useOperation()
  // El servidor sólo acepta peligros de la faena del requisito; uno sin faena admite cualquiera.
  const eligibleHazards = requirementWorksiteId ? hazards.filter((hazard) => hazard.worksiteId === requirementWorksiteId) : hazards
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const nextRisk = riskEntryId === NONE ? null : riskEntryId
    operation.run(() => updateEppRequirementAction({
      id,
      enforcement,
      reason: String(form.get("reason") ?? "").trim() || undefined,
      ...((currentRiskEntryId ?? null) !== nextRisk ? { riskEntryId: nextRisk } : {}),
    }), () => setOpen(false))
  }
  // Al abrir se parte de lo guardado, no de una edición abandonada.
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) { setEnforcement(currentEnforcement); setRiskEntryId(currentRiskEntryId ?? NONE) } setOpen(value) }}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="text-xs text-[var(--color-primary)] hover:text-[var(--color-primary-ink)] transition-colors"
        >
          Editar
        </button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Editar requisito de EPP</DialogTitle>
            <DialogDescription>Actualiza la exigibilidad o el fundamento del requisito.</DialogDescription>
          </DialogHeader>
          <Field label="Exigibilidad">
            <Select value={enforcement} onValueChange={setEnforcement}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="warning">{EPP_ENFORCEMENT_LABELS.warning}</SelectItem>
                <SelectItem value="blocking">{EPP_ENFORCEMENT_LABELS.blocking}</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {hazards.length > 0 && (
            <Field label="Peligro de la MIPER que lo exige" hint="Opcional. Sólo peligros de la MIPER vigente de la faena del requisito.">
              <Select searchable value={riskEntryId} onValueChange={setRiskEntryId}>
                <SelectTrigger aria-label="Peligro de la MIPER"><SelectValue placeholder="Sin peligro citado" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sin peligro citado</SelectItem>
                  {eligibleHazards.map((hazard) => <SelectItem key={hazard.id} value={hazard.id}>{hazard.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field label="Fundamento" hint="Deja en blanco para mantener el actual.">
            <Textarea name="reason" defaultValue={currentReason} minLength={10} maxLength={2000} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Guardar cambios</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DeactivateRequirementDialog({ id }: { id: string }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => deactivateEppRequirementAction({
      id,
      reason: String(form.get("reason") ?? "").trim(),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="text-xs text-[var(--color-danger)] hover:text-[var(--color-danger-ink)] transition-colors"
        >
          Desactivar
        </button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Desactivar requisito de EPP</DialogTitle>
            <DialogDescription>
              El requisito dejará de generar brechas de cobertura. Esta acción se puede revertir solo editando la base de datos directamente.
            </DialogDescription>
          </DialogHeader>
          <Field label="Motivo de desactivación" hint="Mínimo 10 caracteres. Ej: norma derogada, cargo eliminado.">
            <Textarea name="reason" required minLength={10} maxLength={2000} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" variant="destructive" disabled={operation.pending}>Desactivar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * PER-08 / FR-12: un requisito antiguo por cargo compara texto exacto
 * («Mecánico» no calza con «Mecánico de taller»). Aquí se pasa al cargo del
 * catálogo: se propone el equivalente y quien convierte lo confirma.
 */
export function ConvertPositionDialog({ id, legacyText, positions }: {
  id: string
  legacyText: string | null
  positions: EppPositionOption[]
}) {
  const suggestions = React.useMemo(() => suggestPositionsForText(legacyText, positions), [legacyText, positions])
  const [open, setOpen] = React.useState(false)
  const [positionId, setPositionId] = React.useState(suggestions[0]?.id ?? "")
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    operation.run(() => updateEppRequirementAction({ id, positionId }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) setPositionId(suggestions[0]?.id ?? ""); setOpen(value) }}>
      <DialogTrigger asChild>
        <button type="button" className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0">
          Cargo por texto: conviértelo a cargo del catálogo
        </button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Convertir a cargo del catálogo</DialogTitle>
            <DialogDescription>
              Este requisito compara el texto «{legacyText ?? "—"}» con el cargo escrito de cada persona, así que deja fuera a quien lo tenga escrito distinto.
              Con el cargo del catálogo aplica a todas las personas que lo tengan, sin importar cómo esté escrito.
            </DialogDescription>
          </DialogHeader>
          <Field
            label="Cargo del catálogo"
            hint={suggestions.length > 0 ? `Propuesto por parecido con «${legacyText}»: confírmalo o elige otro.` : "No hay un cargo parecido: busca el que corresponde."}
          >
            <Select searchable value={positionId} onValueChange={setPositionId}>
              <SelectTrigger aria-label="Cargo del catálogo"><SelectValue placeholder="Busca un cargo" /></SelectTrigger>
              <SelectContent>
                {positions.map((position) => <SelectItem key={position.id} value={position.id} textValue={[position.name, ...position.aliases].join(" ")}>{position.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={operation.pending || !positionId}>Convertir</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
