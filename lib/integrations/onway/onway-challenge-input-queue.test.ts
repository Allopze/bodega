import { describe, expect, it } from "vitest"
import {
  createOnwayInputQueue,
  type OnwayQueuedInput,
  type OnwaySendOutcome,
} from "./onway-challenge-input-queue"

/**
 * Un envío que tarda lo que se le diga: simula un servidor cuya respuesta a
 * cada evento demora distinto, que es justo lo que desordenaba el OTP.
 */
function slowSender(delays: Record<string, number> = {}, outcomes: Record<string, OnwaySendOutcome> = {}) {
  const started: string[] = []
  const finished: string[] = []
  let inFlight = 0
  let maxInFlight = 0
  const send = async (input: OnwayQueuedInput): Promise<OnwaySendOutcome> => {
    const label = input.kind === "text" ? `text:${String(input.text)}` : input.kind === "key" ? `key:${String(input.key)}` : `${input.kind}:${String(input.x)}`
    started.push(label)
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    await new Promise((resolve) => setTimeout(resolve, delays[label] ?? 1))
    inFlight--
    finished.push(label)
    return outcomes[label] ?? "ok"
  }
  return { send, started, finished, maxInFlight: () => maxInFlight }
}

describe("cola de la vista asistida de OnWay", () => {
  it("aplica las teclas en el orden escrito aunque el servidor tarde distinto en cada una", async () => {
    // El «1» tarda más que el resto: con envíos sueltos llegaba después del «2».
    const sender = slowSender({ "text:1": 30, "text:2": 1, "text:3": 5, "text:4": 1 })
    const queue = createOnwayInputQueue(sender.send)
    for (const digit of ["1", "2", "3", "4"]) queue.push({ kind: "text", text: digit })
    queue.push({ kind: "key", key: "Enter" })
    await queue.idle()

    expect(sender.finished).toEqual(["text:1", "text:2", "text:3", "text:4", "key:Enter"])
    expect(sender.maxInFlight()).toBe(1)
  })

  it("un clic llega como presionar y después soltar", async () => {
    const sender = slowSender({ "down:0.5": 25 })
    const queue = createOnwayInputQueue(sender.send)
    queue.push({ kind: "down", x: 0.5, y: 0.5 })
    queue.push({ kind: "up", x: 0.5, y: 0.5 })
    await queue.idle()

    expect(sender.finished).toEqual(["down:0.5", "up:0.5"])
  })

  it("funde los movimientos que esperan turno, sin saltarse el clic que viene detrás", async () => {
    const sender = slowSender({ "down:0.1": 20 })
    const queue = createOnwayInputQueue(sender.send)
    queue.push({ kind: "down", x: 0.1, y: 0 })
    // Mientras el `down` está en vuelo llegan varios movimientos: sólo el
    // último importa.
    queue.push({ kind: "move", x: 0.2, y: 0 })
    queue.push({ kind: "move", x: 0.3, y: 0 })
    queue.push({ kind: "move", x: 0.4, y: 0 })
    queue.push({ kind: "up", x: 0.4, y: 0 })
    await queue.idle()

    expect(sender.started).toEqual(["down:0.1", "move:0.4", "up:0.4"])
  })

  it("corta lo pendiente cuando el desafío ya no acepta entradas", async () => {
    const sender = slowSender({}, { "text:1": "stop" })
    const queue = createOnwayInputQueue(sender.send)
    queue.push({ kind: "text", text: "1" })
    queue.push({ kind: "text", text: "2" })
    queue.push({ kind: "key", key: "Enter" })
    await queue.idle()

    expect(sender.started).toEqual(["text:1"])
  })

  it("un fallo de red pierde ese evento y sigue con los siguientes", async () => {
    const sent: string[] = []
    const queue = createOnwayInputQueue(async (input) => {
      if (input.text === "1") throw new TypeError("Failed to fetch")
      sent.push(String(input.text))
      return "ok"
    })
    queue.push({ kind: "text", text: "1" })
    queue.push({ kind: "text", text: "2" })
    await queue.idle()

    expect(sent).toEqual(["2"])
  })

  it("clear descarta lo pendiente y la cola sigue sirviendo después", async () => {
    const sender = slowSender({ "text:a": 20 })
    const queue = createOnwayInputQueue(sender.send)
    queue.push({ kind: "text", text: "a" })
    queue.push({ kind: "text", text: "b" })
    queue.clear()
    await queue.idle()
    queue.push({ kind: "text", text: "c" })
    await queue.idle()

    expect(sender.started).toEqual(["text:a", "text:c"])
  })
})
