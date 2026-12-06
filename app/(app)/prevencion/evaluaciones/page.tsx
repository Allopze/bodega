import type { Metadata } from "next"
import { EvaluationsPage } from "../evaluations-page"

export const metadata: Metadata = { title: "Evaluaciones SST" }

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <EvaluationsPage searchParams={searchParams} />
}
