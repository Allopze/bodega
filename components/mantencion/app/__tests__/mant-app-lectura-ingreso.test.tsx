// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { fireEvent, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { installServer, openAndDefinePin, setupMantAppSuite, startRecordFromOt } from "./mant-app-support"

vi.mock("next-auth/react", () => ({ signOut: vi.fn(), getSession: vi.fn(async () => null) }))

const commitGate = { hold: null as Promise<void> | null }

describe("F60: el registro que sale de una OT en taller parte con la lectura del ingreso", () => {
  setupMantAppSuite(commitGate)

  it("la correctiva abre «Odómetro actual» con la lectura del ingreso (40.400 km en la OT de la prueba), editable", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    startRecordFromOt("Correctiva")
    expect(await screen.findByText(/Paso 1 de 4/)).toBeTruthy()
    const field = screen.getByLabelText("Odómetro actual") as HTMLInputElement
    expect(field.value).toBe("40.400")
    // Sigue siendo la lectura de la persona: se corrige como cualquier otra y pasa por las mismas validaciones.
    fireEvent.change(field, { target: { value: "40500" } })
    expect(field.value).toBe("40.500")
  })

  it("la preventiva también: el equipo está en taller con ese medidor", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    startRecordFromOt("Preventiva")
    expect(await screen.findByText(/Paso 1 de 4/)).toBeTruthy()
    expect((screen.getByLabelText("Odómetro actual") as HTMLInputElement).value).toBe("40.400")
  })
})
