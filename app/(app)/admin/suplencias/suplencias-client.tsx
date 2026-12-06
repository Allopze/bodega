"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/field"
import { PageHeader } from "@/components/ui/page-header"
import { formatDate } from "@/lib/utils"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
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
  activeUsers: ActiveUser[]
  substitutions: SubstitutionRow[]
}

const getStatusBadge = (user: typeof users.$inferSelect, nowMs: number) => {
  if (!user.isActive) return <MetaBadge meta={{ label: "Revocada / inactiva", variant: "danger" }} />
  if (!user.validUntil) return <MetaBadge meta={{ label: "Sin límite", variant: "outline" }} />
  const validUntilDate = new Date(user.validUntil)
  const diffDays = Math.ceil((validUntilDate.getTime() - nowMs) / (1000 * 3600 * 24))
  if (diffDays <= 0) return <MetaBadge meta={{ label: "Vencida", variant: "danger" }} />
  if (diffDays <= 5) return <MetaBadge meta={{ label: `Vence en ${diffDays} días`, variant: "warning" }} />
  return <MetaBadge meta={{ label: `Vigente (${diffDays} días)`, variant: "success" }} />
}

export function SuplenciasClient({ activeUsers, substitutions }: SuplenciasClientProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  // Modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [selectedTitularId, setSelectedTitularId] = useState("")
  const [subName, setSubName] = useState("")
  const [subEmail, setSubEmail] = useState("")
  const [validDays, setValidDays] = useState(30)
  const [activationInviteUrl, setActivationInviteUrl] = useState<string | null>(null)
  const [inviteCopied, setInviteCopied] = useState(false)

  const handleCreate = () => {
    if (!selectedTitularId || !subName.trim() || !subEmail.trim()) {
      setError("Completa todos los campos obligatorios.")
      return
    }
    setError(null)
    startTransition(async () => {
      const res = await createTemporarySubstituteAction({
        substituteForUserId: selectedTitularId,
        name: subName,
        email: subEmail,
        validUntilDays: Number(validDays),
      })
      if (res.ok) {
        const inviteUrl = typeof res.data?.inviteUrl === "string" ? res.data.inviteUrl : null
        setActivationInviteUrl(inviteUrl)
        setInviteCopied(false)
        setIsCreateOpen(false)
        setSelectedTitularId("")
        setSubName("")
        setSubEmail("")
        router.refresh()
      } else {
        setError(res.message || "Error al crear la suplencia.")
      }
    })
  }

  const copyActivationInvite = async () => {
    if (!activationInviteUrl) return
    await navigator.clipboard.writeText(activationInviteUrl)
    setInviteCopied(true)
  }

  const handleExtend = (userId: string, days: number) => {
    setError(null)
    startTransition(async () => {
      const res = await extendTemporarySubstituteAction({ userId, additionalDays: days })
      if (res.ok) {
        router.refresh()
      } else {
        setError(res.message || "Error al extender la suplencia.")
      }
    })
  }

  const handleRevoke = (userId: string) => {
    setError(null)
    startTransition(async () => {
      const res = await revokeTemporarySubstituteAction(userId)
      if (res.ok) {
        router.refresh()
      } else {
        setError(res.message || "Error al revocar la suplencia.")
      }
    })
  }

  const [nowMs] = useState(() => Date.now())

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cuentas temporales de suplencia (R7)"
        description="Gestión de suplencias temporales con herencia automática de roles y faenas del titular"
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Suplencias" },
        ]}
        actions={
          <Button onClick={() => setIsCreateOpen(true)} className="bg-[var(--color-primary)] text-white">
            + Nueva suplencia
          </Button>
        }
      />

      {error && (
        <div className="p-3 text-sm text-[var(--color-danger-ink)] bg-[var(--color-danger-tint)] rounded-md border border-[var(--color-danger-line)]">
          {error}
        </div>
      )}

      {activationInviteUrl && (
        <div className="rounded-md border border-[var(--color-warning-border)] bg-[var(--color-warning-tint)] p-3 text-sm text-[var(--color-warning-ink)]">
          <p className="font-medium">Invitación pendiente de entrega</p>
          <p className="mt-1">El correo no se pudo enviar. Comparte este enlace de activación de forma segura antes de que venza la suplencia.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="max-w-full overflow-x-auto rounded bg-white/70 px-2 py-1 text-xs">{activationInviteUrl}</code>
            <Button size="sm" variant="secondary" onClick={copyActivationInvite}>
              {inviteCopied ? "Enlace copiado" : "Copiar enlace"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setActivationInviteUrl(null)}>Ocultar</Button>
          </div>
        </div>
      )}

      {substitutions.length === 0 ? (
        <EmptyState
          title="Sin suplencias temporales registradas"
          description="Crea una cuenta temporal para reemplazar a un usuario ausente durante un período acotado."
          action={
            <Button onClick={() => setIsCreateOpen(true)} className="bg-[var(--color-primary)] text-white">
              Crear suplencia
            </Button>
          }
        />
      ) : (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
          <div className="overflow-x-auto">
            <TableRoot framed={false}>
            <Table className="text-left">
              <caption className="sr-only">Suplencias temporales de usuarios</caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Suplente</TableHead><TableHead>Reemplaza a (Titular)</TableHead><TableHead>Vigencia hasta</TableHead>
                  <TableHead>Estado</TableHead><TableHead className="text-right">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {substitutions.map(({ user, substituteForName }) => (
                  <TableRow key={user.id} className="hover:bg-[var(--color-surface-hover)]">
                    <TableCell>
                      <div className="font-medium text-[var(--color-text)]">{user.name}</div>
                      <div className="text-xs text-[var(--color-text-muted)]">{user.email}</div>
                    </TableCell>
                    <TableCell className="font-medium text-[var(--color-text-muted)]">
                      {substituteForName || user.substituteForUserId || "—"}
                    </TableCell>
                    <TableCell className="text-[var(--color-text-muted)]">
                      {user.validUntil ? formatDate(user.validUntil) : "—"}
                    </TableCell>
                    <TableCell>{getStatusBadge(user, nowMs)}</TableCell>
                    <TableCell className="text-right space-x-2">
                      {user.isActive && (
                        <>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => handleExtend(user.id, 15)}
                            disabled={isPending}
                          >
                            +15 días
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            className="text-[var(--color-danger-ink)] hover:bg-[var(--color-danger-tint)]"
                            onClick={() => handleRevoke(user.id)}
                            disabled={isPending}
                          >
                            Revocar
                          </Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </TableRoot>
          </div>
        </div>
      )}

      {/* Modal Nueva Suplencia */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Crear cuenta temporal de suplencia</DialogTitle>
            <DialogDescription>
              La cuenta heredará los roles y faenas del titular. El suplente recibirá una invitación para definir su contraseña y sólo podrá usarla hasta el vencimiento indicado.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Usuario titular a reemplazar</Label>
              <Select value={selectedTitularId} onValueChange={setSelectedTitularId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona el usuario ausente" />
                </SelectTrigger>
                <SelectContent>
                  {activeUsers.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Nombre completo del suplente</Label>
              <Input
                placeholder="Ej: Juan Pérez (Reemplazo)"
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Correo electrónico del suplente</Label>
              <Input
                type="email"
                placeholder="suplente@empresa.cl"
                value={subEmail}
                onChange={(e) => setSubEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Vigencia inicial (días)</Label>
              <Select value={String(validDays)} onValueChange={(val) => setValidDays(Number(val))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">7 días (1 semana)</SelectItem>
                  <SelectItem value="15">15 días (quincena)</SelectItem>
                  <SelectItem value="30">30 días (1 mes)</SelectItem>
                  <SelectItem value="60">60 días (2 meses)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setIsCreateOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={isPending}>
              {isPending ? "Creando..." : "Crear suplencia"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
