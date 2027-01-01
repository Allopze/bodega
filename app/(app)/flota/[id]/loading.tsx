import { Skeleton } from "@/components/ui/skeleton"
import { VehicleFichaLoading } from "./_ficha/ficha-loading"

/** Misma grilla que el Resumen: el camión y su preventiva a la izquierda, lo pendiente y los documentos a la derecha. */
export default function Loading() {
  return (
    <VehicleFichaLoading>
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1.95fr)_minmax(0,1fr)] lg:items-start" aria-hidden>
        <div className="grid gap-5">
          <Skeleton className="aspect-[3/2] w-full rounded-[var(--radius-xl)]" />
          <Skeleton className="h-32 w-full rounded-[var(--radius-xl)]" />
        </div>
        <div className="grid gap-5">
          <Skeleton className="h-72 w-full rounded-[var(--radius-xl)]" />
          <Skeleton className="h-48 w-full rounded-[var(--radius-xl)]" />
        </div>
      </div>
    </VehicleFichaLoading>
  )
}
