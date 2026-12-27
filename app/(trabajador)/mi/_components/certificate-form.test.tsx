// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast }))
vi.mock("@/lib/pwa/image-compress", () => ({ compressPhoto: async (file: File) => file }))
const attach = vi.hoisted(() => vi.fn())
vi.mock("../actions", () => ({ attachCertificateAction: attach }))

import { CertificateForm } from "./certificate-form"

beforeEach(() => vi.resetAllMocks())

async function pick(container: HTMLElement, name: string) {
  const [, files] = container.querySelectorAll("input[type=file]")
  fireEvent.change(files!, { target: { files: [new File(["%PDF"], name, { type: "application/pdf" })] } })
  expect(await screen.findByText(name)).toBeInTheDocument()
}
const send = () => fireEvent.click(screen.getByRole("button", { name: "Enviar certificado" }))

it("un rechazo se lee junto al archivo que se envió, y al elegir otro ya no está", async () => {
  attach.mockResolvedValueOnce({ ok: false, message: "No pudimos leer el archivo." })
  const { container } = render(<CertificateForm absenceId="a-1" />)
  await pick(container, "borroso.pdf")
  send()
  expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos leer el archivo.")
  expect(screen.getByText("borroso.pdf")).toBeInTheDocument()
  expect(toast.error).not.toHaveBeenCalled()

  await pick(container, "nitido.pdf")
  expect(screen.queryByRole("alert")).toBeNull()
  attach.mockResolvedValueOnce({ ok: true, message: "Certificado enviado." })
  send()
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Certificado enviado."))
  expect((attach.mock.lastCall![1] as FormData).get("file")).toMatchObject({ name: "nitido.pdf" })
})

it("si resolvieron la solicitud mientras tanto lo avisa: la pantalla nueva puede no traer el formulario", async () => {
  attach.mockResolvedValueOnce({ ok: false, message: "Ya no puedes cambiar el certificado.", data: { refreshed: true } })
  const { container } = render(<CertificateForm absenceId="a-1" />)
  await pick(container, "certificado.pdf")
  send()
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Ya no puedes cambiar el certificado."))
})
