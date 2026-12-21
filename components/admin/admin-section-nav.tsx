import { ParameterNavigation } from "./parameter-navigation"
import type { Session } from "next-auth"
import { adminTabs, getAdminAreas } from "@/components/layout/admin-nav"
import { SegmentedControl } from "@/components/ui/segmented-control"

/** Cada pestaña conserva su URL y su autorización en el servidor. */
export function AdminSectionNav({ session, href }: { session: Session; href: string }) {
  const section = adminTabs(getAdminAreas(session), href)
  if (!section) return null
  const parameters = href.startsWith("/admin/parametros/")
  const links = (
    <SegmentedControl
      ariaLabel={section.group}
      eyebrow={parameters ? undefined : section.group}
      items={section.tabs}
      className={parameters && section.tabs.length === 5
        ? "mb-5 max-sm:[&_a]:basis-[28%] max-sm:[&_a]:grow max-sm:[&_a]:px-1 max-sm:[&_a]:text-center"
        : "mb-5"}
    />
  )
  return parameters ? <ParameterNavigation>{links}</ParameterNavigation> : links
}
