import { screen, within } from "@testing-library/react"

const cards = () => within(screen.getByRole("list", { name: "Órdenes de trabajo como tarjetas" }))

const table = () => within(screen.getByRole("region", { name: "Órdenes de trabajo" }))

export { table, cards }
