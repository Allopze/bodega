"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { RowActions } from "@/components/ui/row-actions"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { monthFullLabel } from "@/lib/combustibles/control/view-helpers"
import type { Login } from "@/lib/fleet/tolls/board"
import { useOperation } from "@/lib/hooks/use-operation"
import { pauseTollAccount, testTollLogin } from "../actions"
import { LastLogin } from "./last-login"
import { RunDialog, type RunOptions } from "./run-dialog"

export type AccountRow = {
  key: string
  name: string
  hasAccess: boolean
  paused: boolean
  login: Login | null
  /** Último mes recibido completo. */
  lastMonth: string | null
}

/**
 * Las concesionarias: si la clave sirve y hasta dónde se ha leído cada una. Las claves se guardan en Administración:
 * `canConfigure` es de quien puede abrir esa pantalla.
 */
export function AccountsTable({ rows, run, canConfigure }: { rows: AccountRow[]; run: RunOptions; canConfigure: boolean }) {
  const [asking, setAsking] = React.useState<string | null>(null)
  const op = useOperation({ feedback: "toast" })
  const router = useRouter()
  const accessHref = (row: AccountRow) => `/admin/peajes?cuenta=${row.key}`
  return (
    <>
      <TableRoot scrollHint>
        <Table>
          <TableCaption className="sr-only">Concesionarias y estado de su acceso</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Concesionaria</TableHead>
              <TableHead>Último ingreso</TableHead>
              <TableHead>Último mes recibido</TableHead>
              <TableHead><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell nowrap className="font-medium">
                  {row.name}
                  {row.paused && <Badge size="sm" className="ml-2">En pausa</Badge>}
                </TableCell>
                <TableCell className="min-w-56">
                  <LastLogin hasAccess={row.hasAccess} login={row.login} />
                </TableCell>
                <TableCell nowrap>{row.lastMonth ? monthFullLabel(row.lastMonth) : "—"}</TableCell>
                <TableCell nowrap className="text-right">
                  {row.hasAccess ? (
                    <RowActions
                      label={row.name}
                      actions={[
                        { label: "Consultar meses", onSelect: () => setAsking(row.key) },
                        { label: "Probar el ingreso", disabled: op.pending, onSelect: () => op.run(() => testTollLogin(row.key)) },
                        { label: row.paused ? "Quitar la pausa" : "Poner en pausa", disabled: op.pending, onSelect: () => op.run(() => pauseTollAccount(row.key, !row.paused)) },
                        { label: "Cambiar usuario y clave", hidden: !canConfigure, onSelect: () => router.push(accessHref(row)) },
                      ]}
                    />
                  ) : (
                    canConfigure && (
                      <Button asChild size="sm" variant="secondary">
                        <Link href={accessHref(row)} aria-label={`Agregar acceso de ${row.name}`}>Agregar acceso</Link>
                      </Button>
                    )
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableRoot>
      {asking && <RunDialog {...run} account={asking} onClose={() => setAsking(null)} />}
    </>
  )
}
