import { Skeleton } from "@/components/ui/skeleton"
import { VehicleFichaLoading } from "./_ficha/ficha-loading"

/** Misma grilla que el resumen, incluso en un teléfono. */
export default function Loading() {
  return (
    <VehicleFichaLoading>
      <div className="grid gap-3 md:grid-cols-2 md:gap-4" aria-hidden>
        {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-40 w-full" />)}
      </div>
    </VehicleFichaLoading>
  )
}
