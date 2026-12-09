"use client"

import * as React from "react"
import { Flask, Heartbeat, UsersThree } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { CreateChoiceButton, type CreateChoice } from "@/components/ui/create-choice-button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { AGENT_TYPE_LABELS } from "@/lib/prevention/hygiene"
import { createExposureAgentAction, createExposureGroupAction, createSurveillanceProgramAction, setExposureAgentActionLevelAction } from "./actions"
import { Field } from "@/components/ui/field"
import { useOperation } from "@/lib/hooks/use-operation"
import { useControllableDialog, type ControllableDialogProps } from "@/lib/hooks/use-controllable-dialog"
import { OperationMessage } from "@/components/prevention/operation-message"

interface AgentOption {
  id: string
  code: string
  name: string
  unit: string
}

/* ── Alta de agente ───────────────────────────────────────────────────────── */

export function NewAgentDialog(control: ControllableDialogProps = {}) {
  const [agentType, setAgentType] = React.useState(Object.keys(AGENT_TYPE_LABELS)[0] ?? "physical")
  // El diálogo sigue montado tras crear: parte de cero al abrir.
  const { open, setOpen, controlled } = useControllableDialog(control, () => setAgentType(Object.keys(AGENT_TYPE_LABELS)[0] ?? "physical"))
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const limit = String(form.get("permissibleLimit") ?? "").trim()
    const actionLevel = String(form.get("actionLevelValue") ?? "").trim()
    operation.run(() => createExposureAgentAction({
      code: form.get("code"),
      name: form.get("name"),
      agentType: form.get("agentType"),
      unit: form.get("unit"),
      permissibleLimit: limit ? Number(limit) : null,
      actionLevelFactor: Number(form.get("actionLevelFactor")),
      actionLevelValue: actionLevel ? Number(actionLevel) : null,
      limitBasis: form.get("limitBasis"),
      surveillanceProtocol: String(form.get("surveillanceProtocol") ?? "") || null,
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!controlled && <DialogTrigger asChild><Button size="sm" variant="secondary">Nuevo agente</Button></DialogTrigger>}
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nuevo agente de exposición</DialogTitle>
            <DialogDescription>
              Sin límite declarado, toda medición del agente se reporta «no comparable», nunca «cumple».
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Código" error={operation.fieldError("code")}><Input name="code" required minLength={2} maxLength={60} placeholder="SIO2-CRIST" /></Field>
            <Field label="Tipo" error={operation.fieldError("agentType")}>
              <Select value={agentType} onValueChange={setAgentType}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(AGENT_TYPE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select><input type="hidden" name="agentType" value={agentType} />
            </Field>
          </div>
          <Field label="Nombre" error={operation.fieldError("name")}><Input name="name" required minLength={3} maxLength={200} placeholder="Sílice cristalina respirable" /></Field>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Límite permisible" hint="Opcional. Vacío = no comparable." error={operation.fieldError("permissibleLimit")}>
              <Input name="permissibleLimit" type="number" step="any" min={0} />
            </Field>
            <Field label="Unidad" hint="Ruido: dB(A) lento, jornada de 8 h; límite 85 dB(A)." error={operation.fieldError("unit")}><Input name="unit" required maxLength={40} placeholder="mg/m³" /></Field>
            <Field label="Nivel de acción" hint="En la unidad del agente. Para ruido (PREXOR): Verificar con el organismo administrador." error={operation.fieldError("actionLevelValue")}>
              <Input name="actionLevelValue" type="number" step="any" min={0} />
            </Field>
          </div>
          <Field label="Factor de respaldo" hint="Sólo si no escribes el nivel de acción: se aplica al límite (0-1) y queda marcado «Por defecto: revisar»." error={operation.fieldError("actionLevelFactor")}>
            <Input name="actionLevelFactor" type="number" step="any" min={0.01} max={1} defaultValue={0.5} required />
          </Field>
          <Field label="Fundamento del límite" hint="Mínimo 5 caracteres. Norma o protocolo de origen." error={operation.fieldError("limitBasis")}>
            <Textarea name="limitBasis" required minLength={5} maxLength={2000} placeholder="DS 594/1999, art. 66" />
          </Field>
          <Field label="Protocolo de vigilancia" hint="Opcional." error={operation.fieldError("surveillanceProtocol")}><Input name="surveillanceProtocol" maxLength={200} /></Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Crear agente</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Nivel de acción del agente (RIE-18) ──────────────────────────────────── */

export function EditActionLevelDialog({ agentId, agentName, unit, current }: { agentId: string; agentName: string; unit: string; current: string | null }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation({ onSuccess: () => setOpen(false) })
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const raw = String(new FormData(event.currentTarget).get("actionLevelValue") ?? "").trim()
    operation.run(() => setExposureAgentActionLevelAction({ agentId, actionLevelValue: raw ? Number(raw) : null }))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0">Editar nivel de acción</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nivel de acción de {agentName}</DialogTitle>
            <DialogDescription>
              Se escribe en la unidad del agente ({unit}). Las mediciones ya registradas conservan el nivel con que se evaluaron.
            </DialogDescription>
          </DialogHeader>
          <Field label={`Nivel de acción (${unit})`} hint="Vacío = vuelve al factor de respaldo, marcado «Por defecto: revisar»." error={operation.fieldError("actionLevelValue")}>
            <Input name="actionLevelValue" type="number" step="any" min={0} defaultValue={current ?? ""} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Guardar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Alta de GES ──────────────────────────────────────────────────────────── */

export function NewGroupDialog({ agents, worksites, ...control }: { agents: AgentOption[]; worksites: { id: string; name: string }[] } & ControllableDialogProps) {
  const [worksiteId, setWorksiteId] = React.useState(worksites[0]?.id ?? "")
  const [agentId, setAgentId] = React.useState(agents[0]?.id ?? "")
  // El diálogo sigue montado tras crear: parte de cero al abrir.
  const { open, setOpen, controlled } = useControllableDialog(control, () => {
    setWorksiteId(worksites[0]?.id ?? "")
    setAgentId(agents[0]?.id ?? "")
  })
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const riskEntryId = String(form.get("riskEntryId") ?? "").trim()
    operation.run(() => createExposureGroupAction({
      code: form.get("code"),
      name: form.get("name"),
      worksiteId: form.get("worksiteId"),
      agentId: form.get("agentId"),
      processDescription: form.get("processDescription"),
      riskEntryId: riskEntryId || null,
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!controlled && <DialogTrigger asChild><Button size="sm">Nuevo grupo de exposición</Button></DialogTrigger>}
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nuevo grupo de exposición similar</DialogTitle>
            <DialogDescription>Reúne a quienes comparten agente, proceso y condiciones, de modo que una medición represente a todo el grupo.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Código"><Input name="code" required minLength={2} maxLength={60} placeholder="GES-CHANC-01" /></Field>
            <Field label="Faena">
              <Select value={worksiteId} onValueChange={setWorksiteId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><input type="hidden" name="worksiteId" value={worksiteId} />
            </Field>
          </div>
          <Field label="Nombre"><Input name="name" required minLength={3} maxLength={200} placeholder="Operadores de chancado" /></Field>
          <Field label="Agente de exposición">
            <Select value={agentId} onValueChange={setAgentId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{agents.map((item) => <SelectItem key={item.id} value={item.id}>{item.name} ({item.unit})</SelectItem>)}</SelectContent></Select><input type="hidden" name="agentId" value={agentId} />
          </Field>
          <Field label="Descripción del proceso" hint="Mínimo 10 caracteres.">
            <Textarea name="processDescription" required minLength={10} maxLength={3000} />
          </Field>
          <Field label="Peligro MIPER de origen" hint="Opcional.">
            <Input name="riskEntryId" placeholder="ID del peligro en la MIPER" />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Crear grupo</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Alta de programa de vigilancia ───────────────────────────────────────── */

export function NewProgramDialog({ agents, worksites, ...control }: { agents: AgentOption[]; worksites: { id: string; name: string }[] } & ControllableDialogProps) {
  const [worksiteId, setWorksiteId] = React.useState(worksites[0]?.id ?? "")
  const [agentId, setAgentId] = React.useState("_none")
  // El diálogo sigue montado tras crear: parte de cero al abrir.
  const { open, setOpen, controlled } = useControllableDialog(control, () => {
    setWorksiteId(worksites[0]?.id ?? "")
    setAgentId("_none")
  })
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const agentId = String(form.get("agentId") ?? "").trim()
    operation.run(() => createSurveillanceProgramAction({
      code: form.get("code"),
      name: form.get("name"),
      protocol: form.get("protocol"),
      agentId: agentId || null,
      worksiteId: form.get("worksiteId"),
      periodicityMonths: Number(form.get("periodicityMonths")),
      legalBasis: form.get("legalBasis"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!controlled && <DialogTrigger asChild><Button size="sm">Nuevo programa de vigilancia</Button></DialogTrigger>}
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nuevo programa de vigilancia</DialogTitle>
            <DialogDescription>Matricular un grupo deriva su nómina completa desde el GES: no se arma a mano.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Código"><Input name="code" required minLength={2} maxLength={60} placeholder="VIG-SILICE-01" /></Field>
            <Field label="Faena">
              <Select value={worksiteId} onValueChange={setWorksiteId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><input type="hidden" name="worksiteId" value={worksiteId} />
            </Field>
          </div>
          <Field label="Nombre"><Input name="name" required minLength={3} maxLength={200} /></Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Protocolo" hint="Ej: PREXOR, CEAL-SM, vigilancia sílice."><Input name="protocol" required minLength={2} maxLength={120} /></Field>
            <Field label="Agente asociado" hint="Opcional.">
              <Select value={agentId} onValueChange={setAgentId}><SelectTrigger><SelectValue placeholder="Sin agente específico" /></SelectTrigger><SelectContent><SelectItem value="_none">Sin agente específico</SelectItem>{agents.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><input type="hidden" name="agentId" value={agentId === "_none" ? "" : agentId} />
            </Field>
          </div>
          <Field label="Periodicidad (meses)"><Input name="periodicityMonths" type="number" min={1} max={120} defaultValue={12} required /></Field>
          <Field label="Fundamento normativo" hint="Mínimo 5 caracteres.">
            <Textarea name="legalBasis" required minLength={5} maxLength={2000} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Crear programa</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Alta desde el header de página ───────────────────────────────────────── */

/**
 * Layout 5 / A3: las tres altas vivían en la barra de filtros y cambiaban con
 * la pestaña (GES sólo en Grupos, programa sólo en Vigilancia). Ahora hay un
 * único "Nuevo" en el header, igual en todas las pestañas.
 *
 * El gateo es el de siempre (D8): el agente es catálogo global y exige
 * `manage`; GES y programa son de la faena y los resuelve el servidor con
 * `assess`. Un GES además necesita un agente y una faena a los que apuntar.
 */
export function HygieneCreateButton({ agents, worksites, canManage, canAssess }: {
  agents: AgentOption[]
  worksites: { id: string; name: string }[]
  canManage: boolean
  canAssess: boolean
}) {
  const choices: CreateChoice[] = []
  if (canManage) choices.push({
    key: "agente",
    label: "Agente de exposición",
    description: "Catálogo global: agente con su límite permisible y nivel de acción.",
    icon: <Flask size={18} />,
    soloLabel: "Nuevo agente",
    render: (state) => <NewAgentDialog {...state} />,
  })
  if (canAssess && agents.length > 0 && worksites.length > 0) choices.push({
    key: "grupo",
    label: "Grupo de exposición similar",
    description: "Personas que comparten agente, proceso y condiciones en una faena.",
    icon: <UsersThree size={18} />,
    soloLabel: "Nuevo grupo de exposición",
    render: (state) => <NewGroupDialog agents={agents} worksites={worksites} {...state} />,
  })
  if (canAssess && worksites.length > 0) choices.push({
    key: "programa",
    label: "Programa de vigilancia",
    description: "Protocolo de vigilancia ocupacional con su periodicidad de control.",
    icon: <Heartbeat size={18} />,
    soloLabel: "Nuevo programa de vigilancia",
    render: (state) => <NewProgramDialog agents={agents} worksites={worksites} {...state} />,
  })
  return <CreateChoiceButton choices={choices} description="Elige qué agregar a higiene y vigilancia." />
}
