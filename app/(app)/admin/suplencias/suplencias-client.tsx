"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowsClockwise, Plus, Prohibit } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { CopyButton } from "@/components/ui/copy-button"
import { DataTable } from "@/components/ui/data-table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PageHeader } from "@/components/ui/page-header"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions, type RowAction } from "@/components/ui/row-actions"
import { SubmitButton } from "@/components/ui/submit-button"
import { TableCell, TableRow } from "@/components/ui/table"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { formatDate } from "@/lib/utils"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  createTemporarySubstituteAction,
  extendTemporarySubstituteAction,
  revokeTemporarySubstituteAction,
} from "./actions"
import type { users } from "@/db/schema"

interface ActiveUser {
  id: string
  name: string
  email: string
}

interface SubstitutionRow {
  user: typeof users.$inferSelect
  substituteForName: string
}

interface SuplenciasClientProps {
  navigation?: React.ReactNode
  activeUsers: ActiveUser[]
  substitutions: SubstitutionRow[]
}

/** Una fila lista para la tabla: el titular y el estado salen de aquí, no se recalculan en cada celda. */
type SubstitutionTableRow = {
  id: string
  name: string
  email: string
  titular: string
  validUntil: string | null
  isActive: boolean
  user: typeof users.$inferSelect
}

const COLUMNS = [
  { key: "name", label: "Suplente", sortable: true },
  { key: "titular", label: "Titular", sortable: true },
  { key: "validUntil", label: "Vigencia hasta", sortable: true },
  { key: "isActive", label: "Estado", sortable: false },
  { key: "", label: "", sortable: false, width: "w-16" },
]

const VALIDITY_OPTIONS = [7, 15, 30, 60] as const

const getStatusBadge = (user: typeof users.$inferSelect, nowMs: number) => {
  if (!user.isActive) return <MetaBadge meta={{ label: "Revocada / inactiva", variant: "danger" }} />
  if (!user.validUntil) return <MetaBadge meta={{ label: "Sin límite", variant: "outline" }} />
  const validUntilDate = new Date(user.validUntil)
  const diffDays = Math.ceil((validUntilDate.getTime() - nowMs) / (1000 * 3600 * 24))
  if (diffDays <= 0) return <MetaBadge meta={{ label: "Vencida", variant: "danger" }} />
  if (diffDays <= 5) return <MetaBadge meta={{ label: `Vence en ${diffDays} ${diffDays === 1 ? "día" : "días"}`, variant: "warning" }} />
  return <MetaBadge meta={{ label: `Vigente (${diffDays} días)`, variant: "success" }} />
}

type CreateFields = "substituteForUserId" | "name" | "email"

/** Qué falta en el diálogo, todo a la vez y bajo cada campo (D2). */
function validateCreate(input: { titularId: string; name: string; email: string }): Partial<Record<CreateFields, string>> {
  const errors: Partial<Record<CreateFields, string>> = {}
  if (!input.titularId) errors.substituteForUserId = "Selecciona al titular que se reemplaza"
  if (!input.name.trim()) errors.name = "Completa este campo"
  if (!input.email.trim()) errors.email = "Completa este campo"
  else if (!/^\S+@\S+\.\S+$/.test(input.email.trim())) errors.email = "Escribe un correo válido"
  return errors
}

export function SuplenciasClient({ navigation, activeUsers, substitutions }: SuplenciasClientProps) {
  const router = useRouter()
  // Extender y revocar son handlers imperativos fuera del diálogo: el resultado va en un aviso.
  const rowOperation = useOperation({ feedback: "toast", onSuccess: () => router.refresh() })
  // El alta vive en el diálogo: sus errores se muestran ahí, no en la página de atrás.
  const createOperation = useOperation()

  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [selectedTitularId, setSelectedTitularId] = useState("")
  const [subName, setSubName] = useState("")
  const [subEmail, setSubEmail] = useState("")
  const [validDays, setValidDays] = useState(30)
  const [clientErrors, setClientErrors] = useState<Partial<Record<CreateFields, string>>>({})
  const [activationInviteUrl, setActivationInviteUrl] = useState<string | null>(null)

  const fieldError = (field: CreateFields) => clientErrors[field] ?? createOperation.fieldError(field)

  function resetCreateForm() {
    setSelectedTitularId("")
    setSubName("")
    setSubEmail("")
    setValidDays(30)
    setClientErrors({})
  }

  function openCreate() {
    resetCreateForm()
    createOperation.setMessage("")
    setIsCreateOpen(true)
  }

  function handleCreate() {
    const errors = validateCreate({ titularId: selectedTitularId, name: subName, email: subEmail })
    setClientErrors(errors)
    if (Object.keys(errors).length > 0) return
    createOperation.run(
      () => createTemporarySubstituteAction({
        substituteForUserId: selectedTitularId,
        name: subName,
        email: subEmail,
        validUntilDays: Number(validDays),
      }),
      (res) => {
        const inviteUrl = typeof res.data?.inviteUrl === "string" ? res.data.inviteUrl : null
        setActivationInviteUrl(inviteUrl)
        setIsCreateOpen(false)
        resetCreateForm()
        // El diálogo se cierra: el resultado se avisa aparte.
        toast.success(res.message ?? "Suplencia creada")
        router.refresh()
      },
    )
  }

  const handleExtend = (userId: string, days: number) => {
    rowOperation.run(() => extendTemporarySubstituteAction({ userId, additionalDays: days }))
  }

  const handleRevoke = (userId: string) => {
    rowOperation.run(() => revokeTemporarySubstituteAction(userId))
  }

  const [nowMs] = useState(() => Date.now())

  const rows: SubstitutionTableRow[] = substitutions.map(({ user, substituteForName }) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    titular: substituteForName || user.substituteForUserId || "—",
    validUntil: user.validUntil,
    isActive: user.isActive,
    user,
  }))

  /** TB4: extender y revocar son acciones raras; van en el menú «⋯» de la fila. */
  const rowActions = (row: SubstitutionTableRow): RowAction[] => [
    {
      label: "Extender 15 días",
      icon: <ArrowsClockwise size={15} />,
      hidden: !row.isActive,
      disabled: rowOperation.pending,
      onSelect: () => handleExtend(row.id, 15),
    },
    {
      label: "Revocar",
      tone: "danger",
      icon: <Prohibit size={15} />,
      hidden: !row.isActive,
      disabled: rowOperation.pending,
      onSelect: () => handleRevoke(row.id),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Suplencias"
        description="Cuentas temporales que reemplazan a un titular ausente y heredan sus roles y faenas."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Suplencias" },
        ]}
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus size={14} />Nueva suplencia
          </Button>
        }
      />
      {navigation}

      {activationInviteUrl && (
        <div className="rounded-md border border-[var(--color-warning-border)] bg-[var(--color-warning-tint)] p-3 text-sm text-[var(--color-warning-ink)]">
          <p className="font-medium">Invitación pendiente de entrega</p>
          <p className="mt-1">El correo no se pudo enviar. Comparte este enlace de activación de forma segura antes de que venza la suplencia.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="max-w-full overflow-x-auto rounded bg-white/70 px-2 py-1 text-xs">{activationInviteUrl}</code>
            <CopyButton value={activationInviteUrl} label="Copiar enlace" copiedLabel="Enlace copiado" />
            <Button size="sm" variant="ghost" onClick={() => setActivationInviteUrl(null)}>Ocultar</Button>
          </div>
        </div>
      )}

      {substitutions.length === 0 ? (
        <EmptyState
          title="Sin suplencias temporales registradas"
          description="Usa «Nueva suplencia» para crear una cuenta temporal que reemplace a un usuario ausente durante un período acotado."
        />
      ) : (
        <DataTable
          caption="Suplencias temporales de usuarios"
          columns={COLUMNS}
          rows={rows}
          searchKeys={["name", "email", "titular"]}
          pageSize={25}
          emptyTitle="Sin resultados"
          emptyDescription="Ninguna suplencia coincide con la búsqueda."
          renderRow={(row) => (
            <TableRow key={row.id}>
              <TableCell>
                <div className="font-medium text-[var(--color-text)]">{row.name}</div>
                <div className="text-xs text-[var(--color-text-muted)]">{row.email}</div>
              </TableCell>
              <TableCell className="font-medium text-[var(--color-text-muted)]">{row.titular}</TableCell>
              <TableCell className="text-[var(--color-text-muted)]">
                {row.validUntil ? formatDate(row.validUntil) : "—"}
              </TableCell>
              <TableCell>{getStatusBadge(row.user, nowMs)}</TableCell>
              <TableCell>
                <div className="flex justify-end">
                  <RowActions label={`suplencia de ${row.name}`} actions={rowActions(row)} />
                </div>
              </TableCell>
            </TableRow>
          )}
          renderMobileCard={(row) => (
            <ResponsiveDataListCard
              key={row.id}
              title={row.name}
              description={row.email}
              status={getStatusBadge(row.user, nowMs)}
              actions={<RowActions label={`suplencia de ${row.name}`} actions={rowActions(row)} />}
            >
              <ResponsiveDataListField label="Titular">{row.titular}</ResponsiveDataListField>
              <ResponsiveDataListField label="Vigencia hasta">
                {row.validUntil ? formatDate(row.validUntil) : "—"}
              </ResponsiveDataListField>
            </ResponsiveDataListCard>
          )}
        />
      )}

      {/* Diálogo Nueva suplencia */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              handleCreate()
            }}
          >
            <DialogHeader>
              <DialogTitle>Nueva suplencia</DialogTitle>
              <DialogDescription>
                La cuenta heredará los roles y faenas del titular. El suplente recibirá una invitación para definir su contraseña y sólo podrá usarla hasta el vencimiento indicado.
              </DialogDescription>
            </DialogHeader>
            {/* Con error de campo, el motivo ya está bajo su campo: no se repite arriba. */}
            {createOperation.message && Object.keys(createOperation.fieldErrors).length === 0 && (
              <p role="alert" className="mb-4 rounded-md border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-3 text-sm text-[var(--color-danger-ink)]">
                {createOperation.message}
              </p>
            )}
            <FieldGroup className="py-2">
              <Field label="Titular a reemplazar" htmlFor="sub-titular" required error={fieldError("substituteForUserId")}>
                <Select value={selectedTitularId} onValueChange={setSelectedTitularId} searchable>
                  <SelectTrigger id="sub-titular" error={!!fieldError("substituteForUserId")}>
                    <SelectValue placeholder="Selecciona al usuario ausente" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeUsers.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.name} ({u.email})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Nombre completo del suplente" htmlFor="sub-name" required error={fieldError("name")}>
                <Input
                  id="sub-name"
                  placeholder="Ej: Juan Pérez"
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  error={!!fieldError("name")}
                  aria-required
                  autoComplete="off"
                />
              </Field>
              <Field label="Correo electrónico del suplente" htmlFor="sub-email" required error={fieldError("email")}>
                <Input
                  id="sub-email"
                  type="email"
                  placeholder="suplente@empresa.cl"
                  value={subEmail}
                  onChange={(e) => setSubEmail(e.target.value)}
                  error={!!fieldError("email")}
                  aria-required
                  autoComplete="off"
                />
              </Field>
              <Field label="Vigencia" htmlFor="sub-days" helper="Después se puede extender de a 15 días.">
                <Select value={String(validDays)} onValueChange={(val) => setValidDays(Number(val))}>
                  <SelectTrigger id="sub-days">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VALIDITY_OPTIONS.map((days) => (
                      <SelectItem key={days} value={String(days)}>{days} días</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setIsCreateOpen(false)}>
                Cancelar
              </Button>
              <SubmitButton label="Crear suplencia" loadingLabel="Creando..." pending={createOperation.pending} />
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
