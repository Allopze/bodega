import { and, between, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { dteDocuments } from "@/db/schema"
import { DtePortalClient } from "@/lib/services/dte-portal/client"
import { buildDtePortalClientConfig } from "@/lib/services/dte-portal/config"
import { downloadDteXml } from "@/lib/services/dte-portal/download"
import type { Portal } from "./portales/adapters/registro"
import { ventanaDeFacturas } from "./portales/control"
import { folioComparable, leerDte, type Dte } from "./portales/dte"

/**
 * Facturas de compra de una concesionaria que pueden cobrar pasadas del mes, leídas de su XML.
 * El detalle guardado en `dte_document_items` no sirve aquí: no trae el período facturado ni qué
 * líneas son exentas.
 */
export async function readInvoices(portal: Portal, month: string): Promise<Dte[]> {
  const { desde, hasta } = ventanaDeFacturas(month)
  const config = await buildDtePortalClientConfig()
  const documents = await db
    .select({ rut: dteDocuments.rutEmisor, type: dteDocuments.tipoDte, folio: dteDocuments.folio })
    .from(dteDocuments)
    .where(
      and(
        inArray(dteDocuments.rutEmisor, [...portal.ruts]),
        eq(dteDocuments.codEmp, config.credentials.codEmp),
        between(dteDocuments.fechaEmision, desde, hasta),
      ),
    )
    .orderBy(dteDocuments.fechaEmision, dteDocuments.folio)
  if (!documents.length) return []

  const client = new DtePortalClient(config)
  const invoices: Dte[] = []
  for (const { rut, type, folio } of documents) {
    const { xml } = await downloadDteXml(client, `empr/Chome/DTEProveedores/PRV_${rut}_${type}_${folio}.xml`)
    const invoice = leerDte(xml)
    if (invoice.rut !== rut || invoice.tipo !== type || invoice.folio !== folioComparable(String(folio)))
      throw new Error(`El XML de la factura ${folio} no corresponde a ese documento.`)
    invoices.push(invoice)
  }
  return invoices
}
