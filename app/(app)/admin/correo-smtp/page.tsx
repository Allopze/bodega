import { AdminSectionNav } from "@/components/admin/admin-section-nav"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requirePermission } from "@/lib/auth/can"
import { PageHeader } from "@/components/ui/page-header"
import { PageContainer } from "@/components/ui/page-container"
import { getEmailsEnabled } from "@/lib/services/system-settings"
import { getEmailDeliveryStatus, getLastDeliveryTest } from "@/lib/services/smtp-settings"
import { CorreoForms } from "./smtp-form"

export const metadata: Metadata = { title: "Correo" }

export default async function CorreoSmtpPage() {
  let session
  try {
    session = await requirePermission("admin:smtp")
  } catch {
    redirect("/forbidden")
  }

  const [status, emailsEnabled, lastTest, brevoTest, resendTest] = await Promise.all([
    getEmailDeliveryStatus(),
    getEmailsEnabled(),
    getLastDeliveryTest(),
    getLastDeliveryTest("brevo"),
    getLastDeliveryTest("resend"),
  ])

  return (
    <PageContainer>
      <PageHeader
        title="Correo"
        description="Proveedores de envío (Brevo y Resend), su orden y la configuración global de notificaciones."
        breadcrumb={[
          { label: "Inicio", href: "/dashboard" },
          { label: "Administración", href: "/admin" },
          { label: "Correo" },
        ]}
      />
      <AdminSectionNav session={session} href="/admin/correo-smtp" />
      <CorreoForms
        status={status}
        initialEmailsEnabled={emailsEnabled}
        lastTest={lastTest}
        providerTests={{ brevo: brevoTest, resend: resendTest }}
      />
    </PageContainer>
  )
}
