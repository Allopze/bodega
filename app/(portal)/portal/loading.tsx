import { SkeletonPage } from "@/components/ui/skeleton"

export default function Loading() {
  return <div className="mx-auto max-w-[1440px] px-4 pt-24 md:px-8"><SkeletonPage rows={8} /></div>
}
