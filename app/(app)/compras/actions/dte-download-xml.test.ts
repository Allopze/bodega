import { describe, it, expect, vi, beforeEach } from "vitest"

const SII_DTE = '<?xml version="1.0" encoding="ISO-8859-1"?><EnvDTE><SetDTE><DTE><Documento><Encabezado><IdDoc><TipoDTE>33</TipoDTE><Folio>45678</Folio><FchEmis>2026-07-28</FchEmis></IdDoc><Emisor><RUTEmisor>76.987.654-3</RUTEmisor><RznSoc>Señalética Ñuble SpA</RznSoc></Emisor><Totales><MntNeto>100000</MntNeto><IVA>19000</IVA><MntTotal>119000</MntTotal></Totales></Encabezado><Detalle><NroLinDet>1</NroLinDet><NmbItem>Casco amarillo</NmbItem><QtyItem>10</QtyItem><UnmdItem>UN</UnmdItem><PrcItem>5000</PrcItem><MontoItem>50000</MontoItem></Detalle></Documento></DTE></SetDTE></EnvDTE>'

const mockRequirePermission = vi.fn()
const mockFindFirst = vi.fn()
const mockUpdateSet = vi.fn()
const mockDownloadDteXml = vi.fn()
const mockMkdirp = vi.fn()
const mockWriteBuffer = vi.fn()
const mockReadBuffer = vi.fn()
const mockUnlink = vi.fn()
const mockStat = vi.fn()

vi.mock("@/lib/auth/can", () => ({
  requirePermission: (...args: unknown[]) => mockRequirePermission(...args),
  can: () => true,
}))
vi.mock("@/db", () => ({
  db: {
    query: { dteDocuments: { findFirst: (...args: unknown[]) => mockFindFirst(...args) } },
    update: () => ({
      set: (...args: unknown[]) => ({
        where: (...whereArgs: unknown[]) => ({
          returning: (...returningArgs: unknown[]) => mockUpdateSet(...args, ...whereArgs, ...returningArgs),
        }),
      }),
    }),
  },
}))
vi.mock("@/db/schema", () => ({ dteDocuments: { id: "dte.id", xmlPath: "dte.xml_path" } }))
vi.mock("@/lib/services/dte-portal/download", () => ({
  downloadDteXml: (...args: unknown[]) => mockDownloadDteXml(...args),
  MAX_DTE_XML_BYTES: 10 * 1024 * 1024,
}))
const PORTAL_CONFIG = {
  baseUrl: "https://clientes.dtefacturaenlinea.cl/facturaenlinea",
  credentials: { rutUsr: "1", rutEmp: "2", clave: "3", codEmp: "433" },
}
vi.mock("@/lib/services/dte-portal/config", () => ({
  buildDtePortalClientConfig: async () => PORTAL_CONFIG,
  readDtePortalConfig: async () => PORTAL_CONFIG,
}))
vi.mock("@/lib/storage/helpers", () => ({
  mkdirp: (...args: unknown[]) => mockMkdirp(...args),
  writeBuffer: (...args: unknown[]) => mockWriteBuffer(...args),
  readBuffer: (...args: unknown[]) => mockReadBuffer(...args),
}))
vi.mock("node:fs", () => ({
  promises: {
    unlink: (...args: unknown[]) => mockUnlink(...args),
    stat: (...args: unknown[]) => mockStat(...args),
  },
}))

const { downloadDteDocumentXml } = await import("./dte-download-xml")

const BASE_DOC = {
  id: "dte-1",
  tipoDte: "33",
  folio: 45678,
  rutEmisor: "76987654-3",
  codEmp: "433",
  montoTotal: 119000,
  xmlPath: null as string | null,
}

describe("downloadDteDocumentXml", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequirePermission.mockResolvedValue({ user: { id: "user-1", isGlobal: true } })
    mockMkdirp.mockResolvedValue(undefined)
    mockWriteBuffer.mockResolvedValue(undefined)
    mockUpdateSet.mockResolvedValue([{ id: "dte-1" }])
    mockUnlink.mockResolvedValue(undefined)
    mockStat.mockResolvedValue({ size: Buffer.byteLength(SII_DTE, "latin1") })
  })

  it("no entrega el XML a un rol de faena aunque tenga purchasing:view", async () => {
    mockRequirePermission.mockResolvedValue({ user: { id: "user-2", isGlobal: false, worksiteIds: ["ws-a"] } })
    expect((await downloadDteDocumentXml("dte-1")).ok).toBe(false)
    expect(mockFindFirst).not.toHaveBeenCalled()
  })

  it("returns an explicit error when the document does not exist", async () => {
    mockFindFirst.mockResolvedValue(undefined)

    const result = await downloadDteDocumentXml("missing")

    expect(result).toEqual({ ok: false, error: "Documento DTE no encontrado" })
    expect(mockDownloadDteXml).not.toHaveBeenCalled()
  })

  it("downloads, parses and persists the XML on first view (reusing lib/services/purchasing-module/dte-parser.ts)", async () => {
    mockFindFirst.mockResolvedValue({ ...BASE_DOC })
    mockDownloadDteXml.mockResolvedValue({ xml: SII_DTE, buffer: Buffer.from(SII_DTE, "latin1") })
    mockUpdateSet.mockResolvedValue([{ id: "dte-1" }])

    const result = await downloadDteDocumentXml("dte-1")

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected ok")
    expect(result.detail.netAmount).toBe(100000)
    expect(result.detail.taxAmount).toBe(19000)
    expect(result.detail.totalAmount).toBe(119000)
    expect(result.detail.items).toHaveLength(1)

    // El enlace se reconstruye desde RUT/tipo/folio ya guardados, sin URL cruda persistida.
    expect(mockDownloadDteXml).toHaveBeenCalledWith(expect.anything(), "empr/Chome/DTEProveedores/PRV_76987654-3_33_45678.xml")
    expect(mockWriteBuffer).toHaveBeenCalledTimes(1)
    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ montoNeto: 100000, iva: 19000, xmlPath: expect.stringContaining("storage/dte/") }),
      expect.anything(),
      expect.anything(),
    )
  })

  it("reuses the cached XML file instead of hitting the portal again", async () => {
    mockFindFirst.mockResolvedValue({ ...BASE_DOC, xmlPath: "storage/dte/already-downloaded.xml" })
    mockReadBuffer.mockResolvedValue(Buffer.from(SII_DTE, "latin1"))

    const result = await downloadDteDocumentXml("dte-1")

    expect(result.ok).toBe(true)
    expect(mockDownloadDteXml).not.toHaveBeenCalled()
    expect(mockReadBuffer).toHaveBeenCalledTimes(1)
  })

  it("falls back to a fresh download when the cached file is missing", async () => {
    mockFindFirst.mockResolvedValue({ ...BASE_DOC, xmlPath: "storage/dte/gone.xml" })
    mockReadBuffer.mockRejectedValue(new Error("ENOENT"))
    mockDownloadDteXml.mockResolvedValue({ xml: SII_DTE, buffer: Buffer.from(SII_DTE, "latin1") })
    mockUpdateSet.mockResolvedValue([{ id: "dte-1" }])

    const result = await downloadDteDocumentXml("dte-1")

    expect(result.ok).toBe(true)
    expect(mockDownloadDteXml).toHaveBeenCalledTimes(1)
  })

  it("does not parse an oversized cached XML and refreshes it through the bounded downloader", async () => {
    mockFindFirst.mockResolvedValue({ ...BASE_DOC, xmlPath: "storage/dte/too-large.xml" })
    mockStat.mockResolvedValue({ size: 10 * 1024 * 1024 + 1 })
    mockDownloadDteXml.mockResolvedValue({ xml: SII_DTE, buffer: Buffer.from(SII_DTE, "latin1") })

    const result = await downloadDteDocumentXml("dte-1")

    expect(result.ok).toBe(true)
    expect(mockReadBuffer).not.toHaveBeenCalled()
    expect(mockDownloadDteXml).toHaveBeenCalledTimes(1)
  })

  it("keeps the first cache winner and removes a concurrent losing file", async () => {
    mockFindFirst.mockResolvedValue({ ...BASE_DOC })
    mockDownloadDteXml.mockResolvedValue({ xml: SII_DTE, buffer: Buffer.from(SII_DTE, "latin1") })
    mockUpdateSet.mockResolvedValue([])

    const result = await downloadDteDocumentXml("dte-1")

    expect(result.ok).toBe(true)
    expect(mockUnlink).toHaveBeenCalledTimes(1)
  })

  it("does not persist amounts nor the file when the XML is not this document", async () => {
    // Mismo folio, OTRO emisor: la comprobación de identidad vivía aguas abajo
    // y esta escritura ya se había commiteado cuando la factura la rechazaba.
    mockFindFirst.mockResolvedValue({ ...BASE_DOC, rutEmisor: "77111222-3" })
    mockDownloadDteXml.mockResolvedValue({ xml: SII_DTE, buffer: Buffer.from(SII_DTE, "latin1") })

    const result = await downloadDteDocumentXml("dte-1")

    expect(result).toEqual({ ok: false, error: "El XML del portal no corresponde a este documento" })
    expect(mockWriteBuffer).not.toHaveBeenCalled()
    expect(mockUpdateSet).not.toHaveBeenCalled()
  })

  it("refuses to download a document belonging to another portal company", async () => {
    mockFindFirst.mockResolvedValue({ ...BASE_DOC, codEmp: "999" })

    const result = await downloadDteDocumentXml("dte-1")

    expect(result).toEqual({ ok: false, error: "El XML de este documento pertenece a otra empresa del portal DTE" })
    expect(mockDownloadDteXml).not.toHaveBeenCalled()
  })

  it("returns an explicit error when the portal download fails", async () => {
    mockFindFirst.mockResolvedValue({ ...BASE_DOC })
    mockDownloadDteXml.mockRejectedValue(new Error("timeout"))

    const result = await downloadDteDocumentXml("dte-1")

    expect(result).toEqual({ ok: false, error: "No se pudo descargar el XML del portal DTE" })
  })

  it("returns an explicit error and cleans the partial file when XML persistence fails", async () => {
    mockFindFirst.mockResolvedValue({ ...BASE_DOC })
    mockDownloadDteXml.mockResolvedValue({ xml: SII_DTE, buffer: Buffer.from(SII_DTE, "latin1") })
    mockWriteBuffer.mockRejectedValue(new Error("disk full"))

    const result = await downloadDteDocumentXml("dte-1")

    expect(result).toEqual({ ok: false, error: "No se pudo guardar el XML del DTE" })
    expect(mockUnlink).toHaveBeenCalledTimes(1)
  })
})
