import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import {
  FOLDER_ORIGIN_LABEL,
  FOLDER_STATUS_LABEL,
  type FolderExigency,
  type FolderStatus,
} from "@/lib/prevention/legal-folder"
import { formatDate } from "@/lib/utils"

const STATUS_VARIANT: Record<FolderStatus, "success" | "warning" | "danger" | "outline" | "neutral"> = {
  vigente: "success",
  vencida: "warning",
  falta: "danger",
  fuera_plataforma: "outline",
  sin_acceso: "neutral",
}

function Evidence({ item }: { item: FolderExigency }) {
  const doc = item.document
  if (!doc) return item.href ? <Link href={item.href} className="text-[var(--color-primary)] hover:underline">Abrir</Link> : <span className="text-[var(--color-text-muted)]">—</span>
  return (
    <div className="min-w-0">
      {item.href ? <Link href={item.href} className="font-medium text-[var(--color-primary)] hover:underline">{doc.title}</Link> : <span className="font-medium">{doc.title}</span>}
      <p className="text-xs text-[var(--color-text-muted)]">
        {doc.version ? `v${doc.version}` : null}
        {doc.version && doc.effectiveDate ? " · " : null}
        {doc.effectiveDate ? `desde ${formatDate(doc.effectiveDate)}` : null}
        {doc.expiresAt ? ` · vence ${formatDate(doc.expiresAt)}` : null}
      </p>
    </div>
  )
}

/**
 * Lista de exigencias (GOB-05). Tabla en escritorio y tarjetas en móvil: la
 * tarjeta lleva la exigencia, su estado y el respaldo, no las seis columnas.
 */
export function CarpetaList({ items }: { items: FolderExigency[] }) {
  return (
    <>
      <div className="hidden md:block">
        <TableRoot>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-[20rem]">Exigencia</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="min-w-[16rem]">Respaldo</TableHead>
                <TableHead>La pide</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.key}>
                  <TableCell>
                    <div className="font-medium">{item.label}</div>
                    <p className="text-xs text-[var(--color-text-muted)]">{item.basis}</p>
                  </TableCell>
                  <TableCell>
                    <MetaBadge meta={{ label: FOLDER_STATUS_LABEL[item.status], variant: STATUS_VARIANT[item.status] }} />
                    {item.detail ? <p className="mt-1 max-w-64 text-xs text-[var(--color-text-muted)]">{item.detail}</p> : null}
                  </TableCell>
                  <TableCell><Evidence item={item} /></TableCell>
                  <TableCell className="text-xs text-[var(--color-text-muted)]">{FOLDER_ORIGIN_LABEL[item.origin]}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableRoot>
      </div>
      <div className="space-y-3 md:hidden">
        {items.map((item) => (
          <ResponsiveDataListCard
            key={item.key}
            title={item.label}
            description={item.basis}
            status={<MetaBadge meta={{ label: FOLDER_STATUS_LABEL[item.status], variant: STATUS_VARIANT[item.status] }} />}
          >
            {item.detail ? <ResponsiveDataListField label="Detalle" className="col-span-2">{item.detail}</ResponsiveDataListField> : null}
            <ResponsiveDataListField label="Respaldo" className="col-span-2"><Evidence item={item} /></ResponsiveDataListField>
          </ResponsiveDataListCard>
        ))}
      </div>
    </>
  )
}
