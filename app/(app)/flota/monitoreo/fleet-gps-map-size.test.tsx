// @vitest-environment jsdom
import { useRef } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GPS_MAP_HEIGHT, GpsMapResizeHandle, useGpsMapHeight } from "./fleet-gps-map-size"

/** El alto del mapa de Monitoreo GPS lo elige cada persona y queda guardado en su navegador. */

const KEY = "fleet-gps-map-height"
const WINDOW_HEIGHT = 1000
const MAP_TOP = 300

function Harness() {
  const mapRef = useRef<HTMLDivElement>(null)
  const { height, preview, commit } = useGpsMapHeight()
  return (
    <>
      <div ref={mapRef} data-testid="map" data-height={height} />
      <GpsMapResizeHandle mapRef={mapRef} height={height} onPreview={preview} onCommit={commit} />
    </>
  )
}

const handle = () => screen.getByRole("separator", { name: "Alto del mapa" })
const height = () => Number(screen.getByTestId("map").dataset.height)

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(WINDOW_HEIGHT)
  // jsdom no calcula layout: el mapa mide lo que dice su alto vigente.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const pixels = (Number(this.dataset.height) / 100) * WINDOW_HEIGHT
    return { top: MAP_TOP, bottom: MAP_TOP + pixels, height: pixels } as DOMRect
  })
  HTMLElement.prototype.setPointerCapture = vi.fn()
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe("alto del mapa GPS", () => {
  it("abre en el alto inicial y no guarda nada hasta que alguien lo cambia", () => {
    render(<Harness />)
    expect(height()).toBe(GPS_MAP_HEIGHT.initial)
    expect(handle().getAttribute("aria-valuenow")).toBe(String(GPS_MAP_HEIGHT.initial))
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it("arrastrar la barra mueve el mapa y se guarda al soltar", () => {
    render(<Harness />)
    const bottom = MAP_TOP + (GPS_MAP_HEIGHT.initial / 100) * WINDOW_HEIGHT
    fireEvent.pointerDown(handle(), { button: 0, pointerId: 1, clientY: bottom + 8 })
    fireEvent.pointerMove(handle(), { pointerId: 1, clientY: bottom + 108 })
    expect(height()).toBe(GPS_MAP_HEIGHT.initial + 10)
    expect(localStorage.getItem(KEY)).toBeNull()
    fireEvent.lostPointerCapture(handle(), { pointerId: 1 })
    expect(localStorage.getItem(KEY)).toBe(String(GPS_MAP_HEIGHT.initial + 10))
    fireEvent.pointerMove(handle(), { pointerId: 1, clientY: bottom - 200 })
    expect(height()).toBe(GPS_MAP_HEIGHT.initial + 10)
  })

  it("un clic sin arrastrar no guarda un alto", () => {
    render(<Harness />)
    fireEvent.pointerDown(handle(), { button: 0, pointerId: 1, clientY: 945 })
    fireEvent.lostPointerCapture(handle(), { pointerId: 1 })
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it("se maneja con el teclado sin pasar de los extremos", () => {
    render(<Harness />)
    fireEvent.keyDown(handle(), { key: "ArrowDown" })
    expect(height()).toBe(GPS_MAP_HEIGHT.initial + GPS_MAP_HEIGHT.step)
    fireEvent.keyDown(handle(), { key: "End" })
    fireEvent.keyDown(handle(), { key: "ArrowDown" })
    expect(height()).toBe(GPS_MAP_HEIGHT.max)
    fireEvent.keyDown(handle(), { key: "Home" })
    fireEvent.keyDown(handle(), { key: "ArrowUp" })
    expect(height()).toBe(GPS_MAP_HEIGHT.min)
  })

  it("recupera el alto guardado, acotado, y el doble clic vuelve al original", () => {
    localStorage.setItem(KEY, "400")
    render(<Harness />)
    expect(height()).toBe(GPS_MAP_HEIGHT.max)
    fireEvent.doubleClick(handle())
    expect(height()).toBe(GPS_MAP_HEIGHT.initial)
  })

  it("ignora un valor guardado que no es un número", () => {
    localStorage.setItem(KEY, "grande")
    render(<Harness />)
    expect(height()).toBe(GPS_MAP_HEIGHT.initial)
  })
})
