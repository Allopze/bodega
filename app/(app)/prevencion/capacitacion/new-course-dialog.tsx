"use client"

import * as React from "react"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { useOperation } from "@/lib/hooks/use-operation"
import { createTrainingCourseAction } from "./actions"

const DEFAULT_AUDIENCE = "Todo el personal"
const TITLE_MIN = 3

export type CreatedCourse = { id: string; code: string }

/**
 * «Nuevo curso»: crea un curso propio de la plataforma, sin esperar a que el
 * programa anual lo traiga en su catálogo. Sólo pide lo que identifica al
 * curso; cómo cuenta en el programa preventivo se resuelve después, en su
 * ficha, con «Vincular actividad» (o antes de tenerlo todo: se puede crear y
 * vincular otro día).
 *
 * Es controlado por la URL (`?nuevo=1`), que es como lo abren el botón de la
 * cabecera, el vacío de la lista y el creador de actividades del programa.
 */
export function NewCourseDialog({ open, onOpenChange, years, defaultYear, onCreated }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Años con catálogo publicado; con uno solo no se pregunta. */
  years: number[]
  defaultYear: number
  onCreated: (course: CreatedCourse) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby="new-course-description">
        {/* Radix desmonta el contenido al cerrar: cada apertura parte de un formulario limpio. */}
        <NewCourseForm years={years} defaultYear={defaultYear} onClose={() => onOpenChange(false)} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  )
}

function NewCourseForm({ years, defaultYear, onClose, onCreated }: {
  years: number[]
  defaultYear: number
  onClose: () => void
  onCreated: (course: CreatedCourse) => void
}) {
  const operation = useOperation()
  const [title, setTitle] = React.useState("")
  const [audience, setAudience] = React.useState(DEFAULT_AUDIENCE)
  const [year, setYear] = React.useState(String(years.includes(defaultYear) ? defaultYear : years[0] ?? defaultYear))
  const [active, setActive] = React.useState(true)
  const [problem, setProblem] = React.useState<string | null>(null)
  // Creado, a la espera de que la URL abra la ficha: el botón no vuelve a quedar libre en ese tramo.
  const [created, setCreated] = React.useState(false)
  const busy = operation.pending || created

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (title.trim().length < TITLE_MIN) {
      setProblem(`Indica el nombre del curso (al menos ${TITLE_MIN} letras).`)
      return
    }
    setProblem(null)
    operation.run(
      () => createTrainingCourseAction({
        title: title.trim(),
        audience: audience.trim() || DEFAULT_AUDIENCE,
        year: Number(year),
        active,
      }),
      (result) => {
        const course = result.data as Partial<CreatedCourse> | undefined
        // Quien recibe el curso nuevo cambia la URL (abre su ficha y cierra el alta): cerrar aquí además
        // competiría con ese cambio y dejaría la ficha sin abrir.
        if (course?.id) {
          setCreated(true)
          onCreated({ id: course.id, code: course.code ?? "" })
        } else {
          onClose()
        }
      },
    )
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <DialogHeader>
        <DialogTitle>Nuevo curso</DialogTitle>
        <DialogDescription id="new-course-description">
          Crea un curso para registrar sus sesiones y vincularlo a una actividad del programa preventivo. El código lo asigna la plataforma.
        </DialogDescription>
      </DialogHeader>
      <Field label="Nombre del curso" htmlFor="new-course-title" required error={problem ?? operation.fieldError("title")}>
        <Input
          id="new-course-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={200}
          placeholder="Ej.: Trabajo en altura"
          disabled={busy}
        />
      </Field>
      <Field label="Dirigido a" htmlFor="new-course-audience" helper="Quiénes deben tomarlo." error={operation.fieldError("audience")}>
        <Input
          id="new-course-audience"
          value={audience}
          onChange={(event) => setAudience(event.target.value)}
          maxLength={200}
          disabled={busy}
        />
      </Field>
      {years.length > 1 && (
        <Field label="Programa del año" htmlFor="new-course-year" error={operation.fieldError("year")}>
          <OptionSelect
            id="new-course-year"
            value={year}
            onValueChange={setYear}
            options={years.map((value) => ({ value: String(value), label: String(value) }))}
            disabled={busy}
          />
        </Field>
      )}
      <div>
        <Checkbox
          id="new-course-active"
          label="Disponible para registrar sesiones"
          checked={active}
          onChange={(event) => setActive(event.target.checked)}
          disabled={busy}
        />
        <p className="mt-0.5 pl-6 text-xs text-[var(--color-text-muted)]">
          Si lo desmarcas, el curso queda creado pero no se ofrece al registrar sesiones hasta que lo actives.
        </p>
      </div>
      <OperationMessage operation={operation} />
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button type="submit" loading={busy}>Crear curso</Button>
      </DialogFooter>
    </form>
  )
}
