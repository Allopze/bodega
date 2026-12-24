import { describe, expect, it } from "vitest"
import { onwayLoginTextForLog, saysOnwayCredentialsRejected } from "./onway-login-outcome"

describe("saysOnwayCredentialsRejected", () => {
  it.each([
    "Wrong email or password",
    "Incorrect email address, username, or password",
    "Invalid credentials",
    "Correo electrónico o contraseña incorrectos",
    "El usuario o la contraseña ingresada es inválida",
  ])("reconoce «%s»", (text) => {
    expect(saysOnwayCredentialsRejected(`Welcome\n${text}\nContinue`)).toBe(true)
  })

  it.each([
    "",
    "Email address *\nPassword *\nReset password\nContinue",
    "Please enter an email address\nPassword is required",
    "The password is too weak",
    "Oops!, something went wrong",
    "Too many requests. Please try again later.",
    "Your account has been blocked after multiple consecutive login attempts.",
  ])("no confunde con rechazo «%s»", (text) => {
    expect(saysOnwayCredentialsRejected(text)).toBe(false)
  })
})

describe("onwayLoginTextForLog", () => {
  it("quita los correos, junta las líneas y acota el largo", () => {
    expect(onwayLoginTextForLog("Hola\n operador@example.com \n bloqueado")).toBe("Hola [correo] bloqueado")
    expect(onwayLoginTextForLog("x ".repeat(400)).length).toBeLessThanOrEqual(300)
  })
})
