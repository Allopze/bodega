// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { DocumentacionView } from "./documentacion-view"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/prevencion/documentacion",
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("./actions", () => ({
  archiveSstDocumentAction: vi.fn(),
  createAndUploadSstDocumentAction: vi.fn(),
  createSstDocumentFolderAction: vi.fn(),
  moveSstDocumentAction: vi.fn(),
  renameSstDocumentFolderAction: vi.fn(),
  moveSstDocumentFolderAction: vi.fn(),
  archiveSstDocumentFolderAction: vi.fn(),
  restoreSstDocumentFolderAction: vi.fn(),
}))

import {
  archiveSstDocumentAction,
  archiveSstDocumentFolderAction,
  moveSstDocumentAction,
  moveSstDocumentFolderAction,
  renameSstDocumentFolderAction,
  restoreSstDocumentFolderAction,
} from "./actions"

afterEach(() => { cleanup(); vi.clearAllMocks() })

const counters = {
  total: 1,
  byStatus: {
    borrador: 0,
    en_revision: 0,
    observado: 0,
    aprobado: 0,
    vigente: 1,
    vencido: 0,
    reemplazado: 0,
    archivado: 0,
  },
  expiringSoon: { within7: 0, within15: 0, within30: 0 },
  pendingReview: 0,
  observed: 0,
  ackPending: 0,
}

function firstFolderTile() {
  // Both the primary trigger (Link in list / role="button" tile in grid) and
  // the selection checkbox carry a matching label, so we filter out the
  // <input> and keep the element that actually owns the contextmenu listener.
  const matches = screen.getAllByLabelText(/Carpeta Protocolos MINSAL/i)
  const trigger = matches.find((el) => el.tagName !== "INPUT")
  if (!trigger) throw new Error("Expected folder trigger (link or tile) to be present")
  return trigger
}

/** Confirma el diálogo de archivado que se abre antes de llamar al servidor. */
function confirmArchive(title: string) {
  const dialog = screen.getByRole("dialog", { name: title })
  fireEvent.click(within(dialog).getByRole("button", { name: "Archivar" }))
}

const FOLDER = {
  id: "sdf-1",
  parentId: null,
  name: "Protocolos MINSAL",
  worksiteId: null,
  updatedAt: "2026-07-02T00:00:00.000Z",
}

const DOCUMENT = {
  id: "sdoc-1",
  title: "Procedimiento trabajo seguro",
  internalCode: "PTS-001",
  categorySlug: "gestion_preventiva",
  status: "vigente",
  confidentiality: "publico_interno",
  worksiteId: "ws-1",
  worksiteName: "Faena Norte",
  responsibleUserId: null,
  responsibleName: null,
  uploaderName: "Prevencionista",
  expiresAt: "2026-08-01",
  daysUntilExpiry: 29,
  currentVersionId: "sdv-1",
  fileName: "procedimiento.pdf",
  mimeType: "application/pdf",
  fileSize: 2048,
  requiresAcknowledgment: false,
  updatedAt: "2026-07-02T00:00:00.000Z",
}

/** Una sola página y nada sin clasificar: lo que no importa a cada caso. */
const LIST = { pagination: { page: 1, totalItems: 1, totalPages: 1, offset: 0, limit: 50, from: 1, to: 1 }, unclassifiedCount: 0 }

describe("DocumentacionView", () => {
  it("pagina conservando los criterios y cuenta los sin clasificar de toda la lista", () => {
    render(
      <DocumentacionView
        counters={counters}
        documents={[DOCUMENT]}
        folders={[]}
        folderOptions={[]}
        searchParams={{ q: "arnés", folder: "sdf-1", page: "2" }}
        pagination={{ page: 2, totalItems: 120, totalPages: 3, offset: 50, limit: 50, from: 51, to: 100 }}
        unclassifiedCount={7}
        canManage
        canArchive
        userId="test-user"
      />,
    )
    const next = new URL(screen.getByRole("link", { name: "Página siguiente" }).getAttribute("href")!, "http://x")
    expect(Object.fromEntries(next.searchParams)).toEqual({ q: "arnés", folder: "sdf-1", page: "3" })
    expect(screen.getByText(/7 documentos sin clasificar en esta lista/)).toBeInTheDocument()
    const only = new URL(screen.getByRole("link", { name: "Ver sólo los sin clasificar" }).getAttribute("href")!, "http://x")
    expect(Object.fromEntries(only.searchParams)).toEqual({ q: "arnés", folder: "sdf-1", sin_tipo: "1" })
  })

  it("renders the document library with a view-mode toggle and the columns a fiscalizador asks for (GOB-12), without state filters", () => {
    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[DOCUMENT]}
        folders={[FOLDER]}
        folderOptions={[]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    expect(screen.getByRole("group", { name: "Cambiar modo de vista" })).toBeInTheDocument()
    // The folder/document are reachable by their aria-label in either view
    // (list renders a link, grid renders a button); the toggle is what
    // switches between them — see the next test for that interaction.
    expect(screen.getAllByLabelText(/Carpeta Protocolos MINSAL/i).length).toBeGreaterThan(0)
    expect(screen.getAllByLabelText(/Documento Procedimiento trabajo seguro/i).length).toBeGreaterThan(0)
    // GOB-12: tipo documental, versión, faena, vigencia y estado; el formato ya no se llama «Tipo».
    for (const name of ["Tipo documental", "Versión", "Faena", "Vigente hasta", "Estado", "Formato"]) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument()
    }
    expect(screen.queryByRole("columnheader", { name: "Tipo" })).not.toBeInTheDocument()
    expect(screen.queryByRole("columnheader", { name: "Responsable" })).not.toBeInTheDocument()
    expect(screen.queryByText("Vencidos")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Filtrar" })).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText("Buscar en documentación...")).not.toBeInTheDocument()
  })

  it("alerts that a document without a type proves nothing, and shows acknowledgements as N of M", () => {
    const typed = { ...DOCUMENT, id: "sdoc-typed", title: "RIOHS 2026", typeId: "sstdt-riohs", typeName: "Reglamento Interno", versionNumber: 3, status: "vigente", requiresAcknowledgment: true, ackDone: 4, ackTotal: 9, inFolder: true }
    const untyped = { ...DOCUMENT, id: "sdoc-untyped", title: "Sin tipo", typeId: null }
    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[typed, untyped]}
        folders={[]}
        folderOptions={[]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        unclassifiedCount={1}
        canManage
        canArchive
        userId="test-user"
      />,
    )
    expect(screen.getByText(/1 documento sin clasificar en esta lista/)).toBeInTheDocument()
    expect(screen.getByText("Acuses 4 de 9")).toBeInTheDocument()
    expect(screen.getByText("En la carpeta")).toBeInTheDocument()
    expect(screen.getByText("v3")).toBeInTheDocument()
  })

  it("shows only nonzero attention counters authorized for the current scope", () => {
    render(
      <DocumentacionView
        counters={{ ...counters, pendingReview: 2, observed: 1, ackPending: 3, expiringSoon: { within7: 1, within15: 2, within30: 4 } }}
        documents={[DOCUMENT]}
        folders={[]}
        folderOptions={[]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    expect(screen.getByText("Atención documental")).toBeInTheDocument()
    expect(screen.getByText("2 por revisar")).toBeInTheDocument()
    expect(screen.getByText("4 vencen en 30 días")).toBeInTheDocument()
  })

  it("renders the server-filtered result without a second client-side search", () => {
    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[
          DOCUMENT,
          {
            ...DOCUMENT,
            id: "sdoc-2",
            title: "Matriz de riesgos",
            internalCode: "MAT-001",
            fileName: "matriz.xlsx",
            mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          },
        ]}
        folders={[FOLDER]}
        folderOptions={[]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    expect(screen.getAllByLabelText(/Carpeta Protocolos MINSAL/i).length).toBeGreaterThan(0)
    expect(screen.getAllByLabelText(/Documento Procedimiento trabajo seguro/i).length).toBeGreaterThan(0)
    expect(screen.getAllByLabelText(/Documento Matriz de riesgos/i).length).toBeGreaterThan(0)
  })

  // Los 99 del RE-08 se sembraron como inventario: borrador y sin versión. La
  // ruta de descarga responde 404 en JSON y el atributo `download` lo guardaba
  // como archivo, así que quien pedía el documento recibía un `.json`.
  it("sólo ofrece descargar un documento que tiene versión vigente", () => {
    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[
          DOCUMENT,
          { ...DOCUMENT, id: "sdoc-2", title: "Política del Sistema Integrado", currentVersionId: null, fileName: null, mimeType: null, fileSize: null },
        ]}
        folders={[]}
        folderOptions={[]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage={false}
        canArchive={false}
        userId="test-user"
      />,
    )

    const downloads = screen.getAllByRole("link", { name: /^Descargar$/ })
    expect(downloads).toHaveLength(1)
    expect(downloads[0]).toHaveAttribute("href", "/api/prevencion/documentacion/sdoc-1?download=1")
    expect(screen.getByText("Sin archivo")).toBeInTheDocument()

    fireEvent.contextMenu(screen.getAllByText("Política del Sistema Integrado")[0]!)
    const menu = screen.getByRole("menu", { name: "Acciones" })
    expect(within(menu).queryByRole("menuitem", { name: "Descargar" })).not.toBeInTheDocument()
  })

  it("lets the user switch between list and grid via the toggle", () => {
    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[{ ...DOCUMENT, expiresAt: null, daysUntilExpiry: null, currentVersionId: null }]}
        folders={[FOLDER]}
        folderOptions={[]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    // First paint is "list" — the table headers are present and the folder appears as a row.
    expect(screen.getByRole("columnheader", { name: "Nombre" })).toBeInTheDocument()
    expect(screen.getAllByRole("link", { name: /Protocolos MINSAL/i }).length).toBeGreaterThan(0)

    // Switch to grid — columns disappear, the folder becomes a button tile.
    fireEvent.click(screen.getByRole("button", { name: "Cambiar a vista de cuadrícula" }))
    expect(screen.queryByRole("columnheader", { name: "Nombre" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Carpeta Protocolos MINSAL/i })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Documento Procedimiento trabajo seguro/i })).toBeInTheDocument()

    // Back to list.
    fireEvent.click(screen.getByRole("button", { name: "Cambiar a vista de lista" }))
    expect(screen.getByRole("columnheader", { name: "Nombre" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Carpeta Protocolos MINSAL/i })).not.toBeInTheDocument()
  })

  it("renders a context menu with right click for folders, regardless of view mode", () => {
    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[]}
        folders={[FOLDER]}
        folderOptions={[{ id: "sdf-2", parentId: null, name: "Procedimientos" }]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    fireEvent.contextMenu(firstFolderTile(), { clientX: 140, clientY: 220 })

    expect(screen.getByRole("menu", { name: /Acciones/i })).toBeInTheDocument()
    expect(screen.getByRole("menu", { name: /Acciones/i })).toHaveStyle({ left: "140px", top: "220px" })
    expect(screen.getByRole("menuitem", { name: "Renombrar" })).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "Mover" })).toBeInTheDocument()
    expect(screen.getByRole("menuitem", { name: "Archivar" })).toBeInTheDocument()

    fireEvent.keyDown(document, { key: "Escape" })
    expect(screen.queryByRole("menu", { name: /Acciones/i })).not.toBeInTheDocument()
  })

  it("submits folder rename, move, and archive actions", async () => {
    vi.mocked(renameSstDocumentFolderAction).mockResolvedValue({ ok: true })
    vi.mocked(moveSstDocumentFolderAction).mockResolvedValue({ ok: true })
    vi.mocked(archiveSstDocumentFolderAction).mockResolvedValue({ ok: true })

    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[]}
        folders={[FOLDER]}
        folderOptions={[
          { id: "sdf-1", parentId: null, name: "Protocolos MINSAL" },
          { id: "sdf-2", parentId: null, name: "Procedimientos" },
        ]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    fireEvent.contextMenu(firstFolderTile())
    fireEvent.click(screen.getByRole("menuitem", { name: "Renombrar" }))
    fireEvent.change(screen.getByLabelText("Nombre de carpeta"), { target: { value: "Protocolos actualizados" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar nombre" }))
    await waitFor(() => expect(renameSstDocumentFolderAction).toHaveBeenCalledWith({ id: "sdf-1", name: "Protocolos actualizados" }))

    fireEvent.contextMenu(firstFolderTile())
    fireEvent.click(screen.getByRole("menuitem", { name: "Mover" }))
    fireEvent.click(screen.getByRole("button", { name: "Mover carpeta a destino" }))
    await waitFor(() => expect(moveSstDocumentFolderAction).toHaveBeenCalledWith({ id: "sdf-1", parentId: null }))

    fireEvent.contextMenu(firstFolderTile())
    fireEvent.click(screen.getByRole("menuitem", { name: "Archivar" }))
    // Archivar pide confirmación antes de llamar al servidor.
    expect(archiveSstDocumentFolderAction).not.toHaveBeenCalled()
    confirmArchive("Archivar carpeta")
    await waitFor(() => expect(archiveSstDocumentFolderAction).toHaveBeenCalledWith({ id: "sdf-1" }))
  })

  it("cancelar la confirmación no archiva la carpeta", () => {
    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[]}
        folders={[FOLDER]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    fireEvent.contextMenu(firstFolderTile())
    fireEvent.click(screen.getByRole("menuitem", { name: "Archivar" }))
    const dialog = screen.getByRole("dialog", { name: "Archivar carpeta" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }))
    expect(screen.queryByRole("dialog", { name: "Archivar carpeta" })).not.toBeInTheDocument()
    expect(archiveSstDocumentFolderAction).not.toHaveBeenCalled()
  })

  /*
   * Cada acción de la vista ignoraba el rechazo: el diálogo quedaba abierto sin
   * explicación. Ahora el motivo del servicio sale en un aviso.
   */
  it("avisa con el motivo cuando el servidor rechaza mover una carpeta", async () => {
    const { toast } = await import("@/lib/toast")
    vi.mocked(moveSstDocumentFolderAction).mockResolvedValue({ ok: false, message: "No se puede mover una carpeta dentro de sí misma." })
    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[]}
        folders={[FOLDER]}
        folderOptions={[{ id: "sdf-1", parentId: null, name: "Protocolos MINSAL" }]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    fireEvent.contextMenu(firstFolderTile())
    fireEvent.click(screen.getByRole("menuitem", { name: "Mover" }))
    fireEvent.click(screen.getByRole("button", { name: "Mover carpeta a destino" }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("No se puede mover una carpeta dentro de sí misma."))
    expect(screen.getByRole("dialog", { name: "Mover carpeta" })).toBeInTheDocument()
  })

  it("supports multi-selection and bulk folder archive", async () => {
    vi.mocked(archiveSstDocumentFolderAction).mockResolvedValue({ ok: true })
    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[{ ...DOCUMENT, expiresAt: null, daysUntilExpiry: null, currentVersionId: null }]}
        folders={[FOLDER]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    fireEvent.click(screen.getByLabelText("Seleccionar carpeta Protocolos MINSAL"))
    fireEvent.click(screen.getByLabelText("Seleccionar documento Procedimiento trabajo seguro"))

    expect(screen.getByText("2 seleccionados")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Archivar carpetas seleccionadas" }))
    expect(archiveSstDocumentFolderAction).not.toHaveBeenCalled()
    confirmArchive("Archivar carpetas seleccionadas")
    await waitFor(() => expect(archiveSstDocumentFolderAction).toHaveBeenCalledWith({ id: "sdf-1" }))
  })

  it("supports bulk document archive and move from the selection toolbar", async () => {
    vi.mocked(archiveSstDocumentAction).mockResolvedValue({ ok: true })
    vi.mocked(moveSstDocumentAction).mockResolvedValue({ ok: true })

    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[
          { ...DOCUMENT, expiresAt: null, daysUntilExpiry: null, currentVersionId: null },
          {
            ...DOCUMENT,
            id: "sdoc-2",
            title: "Matriz de riesgos",
            internalCode: "MAT-001",
            status: "borrador",
            worksiteId: null,
            worksiteName: null,
            currentVersionId: null,
            expiresAt: null,
            daysUntilExpiry: null,
            fileName: null,
            mimeType: null,
            fileSize: null,
          },
        ]}
        folders={[]}
        folderOptions={[{ id: "sdf-2", parentId: null, name: "Procedimientos" }]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    fireEvent.click(screen.getByLabelText("Seleccionar documento Procedimiento trabajo seguro"))
    fireEvent.click(screen.getByLabelText("Seleccionar documento Matriz de riesgos"))

    expect(screen.getByRole("link", { name: "Descargar documentos seleccionados" })).toHaveAttribute(
      "href",
      "/api/prevencion/documentacion/bulk-download?ids=sdoc-1%2Csdoc-2",
    )
    fireEvent.click(screen.getByRole("button", { name: "Mover documentos seleccionados" }))
    fireEvent.click(screen.getByRole("button", { name: "Mover documentos a destino" }))
    await waitFor(() => expect(moveSstDocumentAction).toHaveBeenCalledWith({ id: "sdoc-1", folderId: null }))
    expect(moveSstDocumentAction).toHaveBeenCalledWith({ id: "sdoc-2", folderId: null })

    fireEvent.click(screen.getByLabelText("Seleccionar documento Procedimiento trabajo seguro"))
    fireEvent.click(screen.getByLabelText("Seleccionar documento Matriz de riesgos"))
    fireEvent.click(screen.getByRole("button", { name: "Archivar documentos seleccionados" }))
    expect(archiveSstDocumentAction).not.toHaveBeenCalled()
    confirmArchive("Archivar documentos seleccionados")
    await waitFor(() => expect(archiveSstDocumentAction).toHaveBeenCalledWith({ documentId: "sdoc-1" }))
    expect(archiveSstDocumentAction).toHaveBeenCalledWith({ documentId: "sdoc-2" })
  })

  it("restores archived folders from the archived view", async () => {
    vi.mocked(restoreSstDocumentFolderAction).mockResolvedValue({ ok: true })

    render(
      <DocumentacionView
        counters={counters}
        expiring={[]}
        documents={[]}
        folders={[{ ...FOLDER, id: "sdf-archived", name: "Carpeta archivada", archivedAt: "2026-07-02T00:00:00.000Z" }]}
        breadcrumbs={[{ label: "Prevención", href: "/prevencion" }, { label: "Documentación" }]}
        searchParams={{}}
        {...LIST}
        canManage
        canArchive
        userId="test-user"
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: "Restaurar carpeta Carpeta archivada" }))
    await waitFor(() => expect(restoreSstDocumentFolderAction).toHaveBeenCalledWith({ id: "sdf-archived" }))
  })
})
