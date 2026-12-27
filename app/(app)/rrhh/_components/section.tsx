import type { ReactNode } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

/** Tarjeta con título de las fichas de Recursos Humanos. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card as="section" variant="floating">
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
