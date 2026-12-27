/** Documentos laborales cifrados. Dueña: línea 6. */
import type { HrActor, HrDocumentKind, HrSource } from "@/lib/hr/types"
import type { UploadHrDocumentInput } from "@/lib/hr/schemas"
import type { HrClient } from "./actor"

const pending = (): never => { throw new Error("Pendiente: línea 6") }

/** De dónde viene la petición: queda en el registro de accesos. */
export interface HrRequestContext { ip?: string | null; userAgent?: string | null }

export interface HrFile { fileName: string; mimeType: string; buffer: Buffer }

export interface HrDocumentView {
  id: string
  workerId: string
  kind: HrDocumentKind
  title: string
  period: string | null
  status: "vigente" | "anulado"
  absenceId: string | null
  fileName: string
  mimeType: string
  fileSize: number
  source: HrSource
  visibleToWorker: boolean
  uploadedByName: string | null
  createdAt: string
  /** `/api/rrhh/documentos/<id>`. */
  href: string
  canVoid: boolean
}

/**
 * Guarda cifrado y registra el alta. Sin control de acceso: lo llaman la subida de RR. HH., el certificado de la
 * persona y la descarga nocturna. Con `externalId` repetido no hace nada y devuelve `created: false`.
 */
export async function storeHrDocument(_input: {
  workerId: string
  kind: HrDocumentKind
  title: string
  period?: string | null
  absenceId?: string | null
  visibleToWorker?: boolean
  source: HrSource
  externalId?: string | null
  file: HrFile
  actorUserId: string
  context?: HrRequestContext
}): Promise<{ documentId: string; created: boolean }> { return pending() }

export async function uploadHrDocument(_actor: HrActor, _input: UploadHrDocumentInput, _file: HrFile, _context: HrRequestContext): Promise<{ documentId: string }> { return pending() }
/** La persona adjunta el certificado de SU permiso; RR. HH., el de cualquiera. */
export async function attachAbsenceCertificate(_actor: HrActor, _absenceId: string, _file: HrFile, _context: HrRequestContext): Promise<{ documentId: string }> { return pending() }
export async function listWorkerDocuments(_actor: HrActor, _workerId: string): Promise<HrDocumentView[]> { return pending() }
export async function listMyDocuments(_actor: HrActor): Promise<HrDocumentView[]> { return pending() }
/** Descifra, comprueba la huella y registra la lectura, también la denegada. */
export async function readHrDocument(_actor: HrActor, _documentId: string, _context: HrRequestContext): Promise<HrFile> { return pending() }
export async function voidHrDocument(_actor: HrActor, _input: { documentId: string; reason: string }): Promise<void> { return pending() }
/** Certificado vigente de cada ausencia. Lo usa `absences.ts` para `needsCertificate`. */
export async function certificatesByAbsence(_absenceIds: string[], _client?: HrClient): Promise<Map<string, string>> { return pending() }
