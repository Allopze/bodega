/**
 * Firmas de Prevención (plan normativo, Tanda 1): `captureSignature` contra la
 * migración 0417 real. Comprueba los CHECK de coherencia, que la imagen sea un
 * archivo del dominio `signature` subido por quien registra, la huella, y que
 * el archivo quede ligado a la faena.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { eq } from "drizzle-orm"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import * as schema from "@/db/schema"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof inMemoryDb }
// @ts-expect-error PGlite is compatible at runtime
testGlobal.__db = inMemoryDb

vi.mock("@/db", () => ({
  get db() {
    return testGlobal.__db
  },
}))

await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))

const { captureSignature, listSignatures, voidSignature, PreventionSignatureError } = await import("@/lib/services/prevention-signatures")
const { truncateClientIp } = await import("@/lib/prevention/signature-client")

afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const SHA = "a".repeat(64)
const PNG = "storage/signature-evidence/firmaABC123.png"
const SCAN = "storage/signature-evidence/escaneoXYZ789.pdf"
const NOW = "2026-12-09T15:00:00.000Z"

beforeEach(async () => {
  await inMemoryDb.delete(schema.preventionSignatures)
  await inMemoryDb.delete(schema.preventionEvidenceUploads)
  await inMemoryDb.delete(schema.users)
  await inMemoryDb.delete(schema.worksites)
  await inMemoryDb.insert(schema.worksites).values([
    { id: "ws-1", name: "Faena A", code: "FA", isActive: true },
    { id: "ws-2", name: "Faena B", code: "FB", isActive: true },
  ])
  await inMemoryDb.insert(schema.users).values([
    { id: "u-prev", name: "Prevencionista", email: "prev@example.test", hashedPassword: "x" },
    { id: "u-otro", name: "Otra persona", email: "otro@example.test", hashedPassword: "x" },
  ])
  await inMemoryDb.insert(schema.preventionEvidenceUploads).values([
    { path: PNG, domain: "signature", uploadedByUserId: "u-prev", sha256: SHA, sizeBytes: 1200, mimeType: "image/png", createdAt: NOW },
    { path: SCAN, domain: "signature", uploadedByUserId: "u-prev", sha256: "b".repeat(64), sizeBytes: 50_000, mimeType: "application/pdf", createdAt: NOW },
  ])
})

const base = { subjectType: "risk_information" as const, subjectId: "rir-1", role: "trabajador" as const, worksiteId: "ws-1", capturedByUserId: "u-prev" }

describe("captureSignature", () => {
  it("firma en pantalla: guarda imagen y huella, y liga el archivo a la faena", async () => {
    const row = await captureSignature(inMemoryDb as never, { ...base, signature: { method: "pantalla", signerName: "Juana Pérez", imagePath: PNG, imageSha256: SHA } })
    expect(row).toMatchObject({ method: "pantalla", imagePath: PNG, imageSha256: SHA, worksiteId: "ws-1", signerName: "Juana Pérez" })
    const [upload] = await inMemoryDb.select().from(schema.preventionEvidenceUploads).where(eq(schema.preventionEvidenceUploads.path, PNG))
    expect(upload?.worksiteId).toBe("ws-1")
    expect(await listSignatures("risk_information", "rir-1", inMemoryDb as never)).toHaveLength(1)
  })

  it("rechaza una huella distinta de la subida", async () => {
    await expect(captureSignature(inMemoryDb as never, { ...base, signature: { method: "pantalla", signerName: "Juana Pérez", imagePath: PNG, imageSha256: "c".repeat(64) } }))
      .rejects.toBeInstanceOf(PreventionSignatureError)
  })

  it("en pantalla sólo vale el PNG del lienzo", async () => {
    await expect(captureSignature(inMemoryDb as never, { ...base, signature: { method: "pantalla", signerName: "Juana Pérez", imagePath: SCAN, imageSha256: "b".repeat(64) } }))
      .rejects.toThrow(/lienzo/)
  })

  it("papel: guarda el escaneo; otra persona no puede reclamar un archivo ajeno", async () => {
    const row = await captureSignature(inMemoryDb as never, { ...base, signature: { method: "papel", signerName: "Juana Pérez", paperEvidencePath: SCAN } })
    expect(row).toMatchObject({ method: "papel", paperEvidencePath: SCAN, imagePath: null })
    await inMemoryDb.update(schema.preventionEvidenceUploads).set({ worksiteId: null, claimedAt: null }).where(eq(schema.preventionEvidenceUploads.path, PNG))
    await expect(captureSignature(inMemoryDb as never, { ...base, capturedByUserId: "u-otro", signature: { method: "pantalla", signerName: "Juana Pérez", imagePath: PNG, imageSha256: SHA } }))
      .rejects.toThrow()
  })

  it("un archivo ya ligado a otra faena no se reutiliza", async () => {
    await captureSignature(inMemoryDb as never, { ...base, signature: { method: "papel", signerName: "Juana Pérez", paperEvidencePath: SCAN } })
    await expect(captureSignature(inMemoryDb as never, { ...base, worksiteId: "ws-2", subjectId: "rir-2", signature: { method: "papel", signerName: "Juana Pérez", paperEvidencePath: SCAN } }))
      .rejects.toThrow(/otra faena/)
  })

  it("no pudo firmar: exige motivo y no guarda archivo", async () => {
    await expect(captureSignature(inMemoryDb as never, { ...base, signature: { method: "no_pudo_firmar", signerName: "Juana Pérez", unableReason: "no" } }))
      .rejects.toBeInstanceOf(PreventionSignatureError)
    const row = await captureSignature(inMemoryDb as never, { ...base, signature: { method: "no_pudo_firmar", signerName: "Juana Pérez", unableReason: "Mano lesionada, firma la próxima semana" } })
    expect(row).toMatchObject({ method: "no_pudo_firmar", imagePath: null, paperEvidencePath: null })
  })

  it("el CHECK de la base impide una firma en pantalla sin imagen aunque se salte el servicio", async () => {
    await expect(inMemoryDb.insert(schema.preventionSignatures).values({
      id: "sig-x", subjectType: "risk_information", subjectId: "rir-9", role: "trabajador", signerName: "Juana", method: "pantalla",
      signedAt: NOW, capturedByUserId: "u-prev", createdAt: NOW,
    })).rejects.toThrow()
  })

  it("anular deja la fila con quién y por qué, y deja de listarse", async () => {
    const row = await captureSignature(inMemoryDb as never, { ...base, signature: { method: "papel", signerName: "Juana Pérez", paperEvidencePath: SCAN } })
    await voidSignature(inMemoryDb as never, { signatureId: row.id, userId: "u-prev", reason: "Se firmó el registro de otra persona" })
    expect(await listSignatures("risk_information", "rir-1", inMemoryDb as never)).toHaveLength(0)
    await expect(voidSignature(inMemoryDb as never, { signatureId: row.id, userId: "u-prev", reason: "Otra vez" })).rejects.toThrow(/anulada/)
  })
})

describe("rastro del dispositivo (revisión final B1)", () => {
  const sig = { method: "pantalla" as const, signerName: "Juana Pérez", imagePath: PNG, imageSha256: SHA }

  it("guarda la IP truncada y el agente de usuario recortado a 200 caracteres", async () => {
    const row = await captureSignature(inMemoryDb as never, { ...base, signature: sig, clientIp: "190.12.34.56", userAgent: "x".repeat(500) })
    expect(row.clientIp).toBe("190.12.34.0")
    expect(row.userAgent).toHaveLength(200)
  })

  it("IPv6 conserva sólo los primeros 48 bits", async () => {
    const row = await captureSignature(inMemoryDb as never, { ...base, signature: sig, clientIp: "2800:370:ABCD:1234:5678:9abc:def0:1111", userAgent: null })
    expect(row.clientIp).toBe("2800:370:abcd::")
    expect(truncateClientIp("2001:db8::1")).toBe("2001:db8:0::")
    expect(truncateClientIp("no-es-ip")).toBeNull()
  })

  it("sin petición en curso (tests, cron) queda nulo y la API sigue siendo compatible", async () => {
    const row = await captureSignature(inMemoryDb as never, { ...base, signature: sig })
    expect(row.clientIp).toBeNull()
    expect(row.userAgent).toBeNull()
  })
})

describe("la imagen de una firma no se reutiliza (revisión final M1)", () => {
  const sig = { method: "pantalla" as const, signerName: "Juana Pérez", imagePath: PNG, imageSha256: SHA }

  it("la misma imagen no firma otro documento aunque sea de la misma faena", async () => {
    await captureSignature(inMemoryDb as never, { ...base, signature: sig })
    await expect(captureSignature(inMemoryDb as never, { ...base, subjectId: "rir-2", role: "informante", signature: sig }))
      .rejects.toThrow(/ya se usó/)
  })

  it("otra persona de la faena no puede registrar con la imagen que subió alguien más", async () => {
    await inMemoryDb.update(schema.preventionEvidenceUploads).set({ worksiteId: "ws-1", claimedAt: NOW }).where(eq(schema.preventionEvidenceUploads.path, PNG))
    await expect(captureSignature(inMemoryDb as never, { ...base, capturedByUserId: "u-otro", signature: sig })).rejects.toThrow(/Sólo quien subió/)
  })

  it("anulada la firma, la imagen queda libre; el escaneo en papel sí se comparte entre firmas", async () => {
    const first = await captureSignature(inMemoryDb as never, { ...base, signature: sig })
    await voidSignature(inMemoryDb as never, { signatureId: first.id, userId: "u-prev", reason: "Se firmó el registro equivocado" })
    await captureSignature(inMemoryDb as never, { ...base, subjectId: "rir-2", signature: sig })
    const paper = { method: "papel" as const, signerName: "Juana Pérez", paperEvidencePath: SCAN }
    await captureSignature(inMemoryDb as never, { ...base, subjectId: "rir-3", signature: paper })
    await captureSignature(inMemoryDb as never, { ...base, subjectId: "rir-3", role: "informante", signature: paper })
  })

  it("el índice único de la base lo respalda aunque se salte la comprobación previa", async () => {
    await captureSignature(inMemoryDb as never, { ...base, signature: sig })
    await expect(inMemoryDb.insert(schema.preventionSignatures).values({
      id: "sig-dup", subjectType: "risk_information", subjectId: "rir-8", role: "informante", signerName: "Otro", method: "pantalla", imagePath: PNG, imageSha256: SHA,
      worksiteId: "ws-1", signedAt: NOW, capturedByUserId: "u-prev", createdAt: NOW,
    })).rejects.toThrow()
  })
})
