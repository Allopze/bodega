import { Skeleton } from "@/components/ui/skeleton"

export default function MiLoading() {
  return (
    <div role="status" aria-label="Cargando" className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-6">
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-14 w-full rounded-2xl" />
      <Skeleton className="h-14 w-full rounded-2xl" />
    </div>
  )
}
