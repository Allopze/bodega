"use client"

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { PERFORMANCE_FAMILIES, PERFORMANCE_FAMILY_LABELS, type PerformanceFamily } from "@/lib/combustibles/control/contracts"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatQty } from "@/lib/utils"
import { setEquipmentTypeFamilyAction } from "../actions"
import type { EquipmentTypeRow } from "../config-types"

const OUTSIDE = "_none"

export function EquipmentFamiliesTable({ types, catalogHref }: {
  types: EquipmentTypeRow[]
  /** Dónde se crean los tipos de equipo; `null` si la persona no tiene acceso a ese catálogo. */
  catalogHref: string | null
}) {
  const op = useOperation({ feedback: "toast" })
  // Valor elegido: se muestra de inmediato y coincide con el que queda en la base; si la acción falla, vuelve al anterior.
  const [overrides, setOverrides] = React.useState<Record<string, PerformanceFamily | null>>({})
  function change(type: EquipmentTypeRow, value: string) {
    const family = value === OUTSIDE ? null : (value as PerformanceFamily)
    setOverrides((current) => ({ ...current, [type.id]: family }))
    op.run(
      () => setEquipmentTypeFamilyAction({ equipmentTypeId: type.id, family }),
      undefined,
      () => setOverrides((current) => { const { [type.id]: _failed, ...rest } = current; return rest }),
    )
  }
  return types.length === 0 ? (
    <EmptyState
      compact
      align="start"
      title="No hay tipos de equipo"
      description="Los tipos de equipo se crean en el catálogo de flota. Cuando existan, asígnales aquí su familia de rendimiento."
      action={catalogHref ? <Button asChild size="sm" variant="secondary"><Link href={catalogHref}>Ir a los tipos de equipo</Link></Button> : undefined}
    />
  ) : (
    <>
      <div className="hidden md:block">
        <TableRoot aria-label="Familias de rendimiento por tipo de equipo">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tipo de equipo</TableHead>
                <TableHead className="text-right">Equipos</TableHead>
                <TableHead>Familia</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {types.map((type) => {
                const family = type.id in overrides ? overrides[type.id]! : type.performanceFamily
                return (
                  <TableRow key={type.id}>
                    <TableCell className="font-medium">{type.name}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{formatQty(type.vehicleCount)}</TableCell>
                    <TableCell><FamilySelect type={type} family={family} onChange={change} disabled={op.pending} /></TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableRoot>
      </div>

      {/* TB6: en el teléfono la fila es una tarjeta con identidad, la señal y dos datos. */}
      <div className="grid grid-cols-1 gap-2 md:hidden">
        {types.map((type) => {
          const family = type.id in overrides ? overrides[type.id]! : type.performanceFamily
          return (
            <ResponsiveDataListCard key={type.id} title={type.name}>
              <ResponsiveDataListField label="Equipos">{formatQty(type.vehicleCount)}</ResponsiveDataListField>
              <ResponsiveDataListField label="Familia" className="col-span-2">
                <FamilySelect type={type} family={family} onChange={change} disabled={op.pending} />
              </ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        })}
      </div>
    </>
  )
}

function FamilySelect({ type, family, onChange, disabled }: {
  type: EquipmentTypeRow
  family: PerformanceFamily | null
  onChange: (type: EquipmentTypeRow, value: string) => void
  disabled: boolean
}) {
  return (
    <Select value={family ?? OUTSIDE} onValueChange={(value) => onChange(type, value)} disabled={disabled}>
      <SelectTrigger className="w-full max-w-sm" aria-label={`Familia de rendimiento de ${type.name}`}><SelectValue /></SelectTrigger>
      <SelectContent>
        {PERFORMANCE_FAMILIES.map((item) => <SelectItem key={item} value={item}>{PERFORMANCE_FAMILY_LABELS[item]}</SelectItem>)}
        <SelectItem value={OUTSIDE}>Fuera de las vistas de rendimiento</SelectItem>
      </SelectContent>
    </Select>
  )
}
