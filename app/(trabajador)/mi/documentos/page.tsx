import { redirect } from "next/navigation"
import { EmptyState } from "@/components/ui/empty-state"
import { HR_DOCUMENT_KIND_LABELS } from "@/lib/hr/catalog"
import { getMyHrHome } from "@/lib/services/hr/absences"
import { listMyDocuments } from "@/lib/services/hr/documents"
import { formatDate } from "@/lib/utils"
import { MiScreen } from "../_components/mi-screen"
import { requireMi } from "../_components/mi-session"

export default async function DocumentosPage() {
  const { actor } = await requireMi()
  if ((await getMyHrHome(actor)).state === "sin_ficha") redirect("/mi")
  const documents = (await listMyDocuments(actor)).filter((document) => document.status === "vigente")

  return (
    <MiScreen title="Mis documentos" back="/mi">
      {documents.length === 0 ? (
        <EmptyState title="Todavía no hay documentos" description="Cuando Recursos Humanos suba uno tuyo, lo vas a ver aquí." />
      ) : (
        <ul className="flex flex-col gap-2">
          {documents.map((document) => (
            <li key={document.id}>
              <a
                href={document.href}
                target="_blank"
                rel="noopener noreferrer"
                className="block min-h-14 rounded-2xl border border-(--color-border) bg-(--color-surface) p-4"
              >
                <span className="block text-base font-semibold break-words text-(--color-text)">{document.title}</span>
                <span className="block text-sm text-(--color-text-muted)">
                  {HR_DOCUMENT_KIND_LABELS[document.kind]} · {formatDate(document.createdAt)}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </MiScreen>
  )
}
