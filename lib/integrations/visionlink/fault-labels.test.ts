import { describe, expect, it } from "vitest"
import { faultDescriptionEs } from "./fault-labels"

describe("faultDescriptionEs (UIUX-230)", () => {
  it("traduce las descripciones completas más frecuentes de prod", () => {
    expect(faultDescriptionEs("Low Intake Manifold Pressure")).toBe("Presión baja en el múltiple de admisión")
    expect(faultDescriptionEs("Warning Lamp short to ground")).toBe("Luz de advertencia en cortocircuito a tierra")
    expect(faultDescriptionEs("High Fuel/Water Separator Water Level")).toBe("Nivel alto de agua en el separador de agua del combustible")
  })

  it("traduce «componente: modo de falla» por partes", () => {
    expect(faultDescriptionEs("Water In Fuel System Switch: Voltage Above Normal"))
      .toBe("Interruptor de agua en el sistema de combustible: voltaje sobre lo normal")
    expect(faultDescriptionEs("Injector Actuation Pressure: Other Failure Mode"))
      .toBe("Presión de actuación de los inyectores: otro modo de falla")
    expect(faultDescriptionEs("Transmission Output Speed Sensor: Erratic, Intermittent, or Incorrect"))
      .toBe("Sensor de velocidad de salida de la transmisión: señal errática, intermitente o incorrecta")
  })

  it("traduce los componentes numerados con su número", () => {
    expect(faultDescriptionEs("Cylinder #3 Injector: Current Below Normal")).toBe("Inyector del cilindro 3: corriente bajo lo normal")
    expect(faultDescriptionEs("Transmission Solenoid 2: Current Below Normal")).toBe("Solenoide 2 de la transmisión: corriente bajo lo normal")
  })

  it("no traduce a medias: si una mitad no se conoce, devuelve null y la tarjeta muestra el original", () => {
    expect(faultDescriptionEs("Unknown Widget: Voltage Above Normal")).toBeNull()
    expect(faultDescriptionEs("Atmospheric Pressure Sensor: Some New Mode")).toBeNull()
    expect(faultDescriptionEs("Something Cat Added Later")).toBeNull()
  })

  it("vacío o nulo no tiene traducción; los espacios de los bordes no estorban", () => {
    expect(faultDescriptionEs(null)).toBeNull()
    expect(faultDescriptionEs("")).toBeNull()
    expect(faultDescriptionEs("  Low Fuel Rail Pressure ")).toBe("Presión baja en el riel de combustible")
  })

  it("cubre las 40 descripciones más frecuentes de prod (2026-12-08)", () => {
    const top40 = [
      "Low Intake Manifold Pressure", "Injector Actuation Pressure: Other Failure Mode",
      "Water In Fuel System Switch: Voltage Above Normal", "Action Alarm: Current Below Normal",
      "Atmospheric Pressure Sensor: Voltage Above Normal", "Warning Lamp short to ground",
      "Implement Lever Float Detent Electromagnet: Current Below Normal", "Left Turbocharger Inlet Pressure Sensor: Voltage Above Normal",
      "Low Fuel Rail Pressure", "Engine Oil Temperature Sensor: Voltage Below Normal", "High Fuel Rail Pressure",
      "Transmission Oil Temperature Sensor: Voltage Above Normal", "Incorrect Antenna Detected by Cellular Radio Module",
      "Transmission Output Speed Sensor: Erratic, Intermittent, or Incorrect", "High Engine Coolant Temperature",
      "High Fuel/Water Separator Water Level", "Travel Alarm: Current Below Normal",
      "Service Brake Pedal Switch: Erratic, Intermittent, or Incorrect", "Implement Lever Float Detent Electromagnet: Current Above Normal",
      "SAE J1939 Data Link: Special Instruction", "Remote Shutdown Input: Voltage Above Normal",
      "Parking Brake Switch: Erratic, Intermittent, or Incorrect", "Transmission Auto/Manual Switch: Voltage Above Normal",
      "Engine Coolant Temperature Sensor: Voltage Above Normal", "Starter Motor Relay: Current Above Normal",
      "Bucket Angle Sensor: Voltage Above Normal", "High Engine Coolant Temperature Warning",
      "Cylinder #3 Injector: Current Below Normal", "Injector Actuation Valve: Other Failure Mode",
      "Cylinder #4 Injector: Current Below Normal", "Inlet Air Restriction Warning", "Transmission Solenoid 2: Current Below Normal",
      "Cylinder #6 Injector: Current Below Normal", "Cylinder #1 Injector: Current Below Normal",
      "Cylinder #5 Injector: Current Below Normal", "Engine Overcrank", "Cylinder #2 Injector: Current Below Normal",
      "Electrical System Voltage: Erratic, Intermittent, or Incorrect", "Drive Motor Speed Not Responding to Command",
      "Parking Brake Applied with Machine in Motion",
    ]
    expect(top40.filter((description) => faultDescriptionEs(description) === null)).toEqual([])
  })
})
