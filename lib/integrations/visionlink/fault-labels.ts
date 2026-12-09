/**
 * Descripciones de falla de Cat (VisionLink) en español (UIUX-230, decisión 2026-12-08).
 *
 * La API de Cat describe en inglés técnico y no hay diccionario oficial en español. Se tradujeron las
 * descripciones que de verdad llegan: en prod, 2.960 registros con 76 textos distintos (consulta del
 * 2026-12-08); las 40 más frecuentes cubren casi todos los registros. La tarjeta muestra el español
 * arriba y deja visible el texto original de Cat, porque con él se busca el repuesto: una traducción
 * dudosa nunca reemplaza al original.
 *
 * Dos formas de calzar, en este orden:
 *  1. La descripción completa (`FULL`): avisos de evento como «Low Intake Manifold Pressure».
 *  2. «Componente: modo de falla» (diagnósticos J1939): el componente (`COMPONENTS`, o un patrón
 *     numerado como «Cylinder #3 Injector») y el modo de falla (`FAILURE_MODES`) se traducen por
 *     separado. Basta con que una de las dos mitades no se conozca para devolver `null`: nunca se
 *     muestra una frase mitad en inglés.
 */

/** Descripciones completas, tal como las escribe Cat. */
const FULL: Record<string, string> = {
  "Low Intake Manifold Pressure": "Presión baja en el múltiple de admisión",
  "Warning Lamp short to ground": "Luz de advertencia en cortocircuito a tierra",
  "Low Fuel Rail Pressure": "Presión baja en el riel de combustible",
  "High Fuel Rail Pressure": "Presión alta en el riel de combustible",
  "Incorrect Antenna Detected by Cellular Radio Module": "El módulo de radio celular detectó una antena incorrecta",
  "High Engine Coolant Temperature": "Temperatura alta del refrigerante del motor",
  "High Engine Coolant Temperature Warning": "Advertencia de temperatura alta del refrigerante del motor",
  "High Fuel/Water Separator Water Level": "Nivel alto de agua en el separador de agua del combustible",
  "Inlet Air Restriction Warning": "Advertencia de restricción del aire de admisión",
  "Engine Overcrank": "Arranque del motor demasiado prolongado",
  "Drive Motor Speed Not Responding to Command": "La velocidad del motor de traslado no responde al mando",
  "Parking Brake Applied with Machine in Motion": "Freno de estacionamiento aplicado con la máquina en movimiento",
}

/** Componentes de los diagnósticos «Componente: modo de falla». */
const COMPONENTS: Record<string, string> = {
  "Injector Actuation Pressure": "Presión de actuación de los inyectores",
  "Injector Actuation Valve": "Válvula de actuación de los inyectores",
  "Water In Fuel System Switch": "Interruptor de agua en el sistema de combustible",
  "Action Alarm": "Alarma de acción",
  "Travel Alarm": "Alarma de traslado",
  "Atmospheric Pressure Sensor": "Sensor de presión atmosférica",
  "Implement Lever Float Detent Electromagnet": "Electroimán del retén de flotación de la palanca del implemento",
  "Left Turbocharger Inlet Pressure Sensor": "Sensor de presión de entrada del turbo izquierdo",
  "Right Turbocharger Inlet Pressure Sensor": "Sensor de presión de entrada del turbo derecho",
  "Engine Oil Temperature Sensor": "Sensor de temperatura del aceite del motor",
  "Engine Coolant Temperature Sensor": "Sensor de temperatura del refrigerante del motor",
  "Transmission Oil Temperature Sensor": "Sensor de temperatura del aceite de la transmisión",
  "Transmission Output Speed Sensor": "Sensor de velocidad de salida de la transmisión",
  "Transmission Auto/Manual Switch": "Selector automático/manual de la transmisión",
  "Service Brake Pedal Switch": "Interruptor del pedal del freno de servicio",
  "Parking Brake Switch": "Interruptor del freno de estacionamiento",
  "SAE J1939 Data Link": "Enlace de datos SAE J1939",
  "Remote Shutdown Input": "Entrada de apagado remoto",
  "Starter Motor Relay": "Relé del motor de arranque",
  "Bucket Angle Sensor": "Sensor de ángulo del balde",
  "Electrical System Voltage": "Voltaje del sistema eléctrico",
}

/** Componentes numerados: «Cylinder #3 Injector», «Transmission Solenoid 2». */
const NUMBERED_COMPONENTS: Array<[RegExp, (n: string) => string]> = [
  [/^Cylinder #(\d+) Injector$/, (n) => `Inyector del cilindro ${n}`],
  [/^Transmission Solenoid (\d+)$/, (n) => `Solenoide ${n} de la transmisión`],
]

/** Modos de falla (FMI de SAE J1939) en la redacción de Cat. */
const FAILURE_MODES: Record<string, string> = {
  "Voltage Above Normal": "voltaje sobre lo normal",
  "Voltage Below Normal": "voltaje bajo lo normal",
  "Current Above Normal": "corriente sobre lo normal",
  "Current Below Normal": "corriente bajo lo normal",
  "Erratic, Intermittent, or Incorrect": "señal errática, intermitente o incorrecta",
  "Other Failure Mode": "otro modo de falla",
  "Special Instruction": "instrucción especial",
  "Abnormal Update Rate": "frecuencia de actualización anormal",
  "Abnormal Frequency, Pulse Width, or Period": "frecuencia, ancho de pulso o período anormal",
  "Not Responding Properly": "no responde correctamente",
  "Mechanical System Not Responding Properly": "el sistema mecánico no responde correctamente",
}

function componentEs(component: string): string | null {
  const known = COMPONENTS[component]
  if (known) return known
  for (const [pattern, label] of NUMBERED_COMPONENTS) {
    const match = pattern.exec(component)
    if (match?.[1]) return label(match[1])
  }
  return null
}

/**
 * La descripción de Cat en español, o `null` si no está en el diccionario (se muestra el original).
 * Ignora los espacios de los bordes; no cambia mayúsculas, porque Cat las escribe siempre igual.
 */
export function faultDescriptionEs(description: string | null | undefined): string | null {
  const text = description?.trim()
  if (!text) return null
  const full = FULL[text]
  if (full) return full
  const separator = text.indexOf(": ")
  if (separator <= 0) return null
  const component = componentEs(text.slice(0, separator))
  const mode = FAILURE_MODES[text.slice(separator + 2)]
  return component && mode ? `${component}: ${mode}` : null
}
