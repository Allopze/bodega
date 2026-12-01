import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { PageContainer } from "@/components/ui/page-container"
import { PageHeader } from "@/components/ui/page-header"
import { requireAnyPermission } from "@/lib/auth/can"

export const metadata: Metadata = { title: "Ayuda de mantención" }
export const dynamic = "force-dynamic"

interface HelpGuide {
  title: string
  steps: string[]
  /** Pantalla donde se hace la tarea. */
  href: string
  linkLabel: string
}

/**
 * Guías de tarea en lenguaje de taller. Los rótulos citados son los que la pantalla muestra
 * (botones, pestañas y avisos); si cambian, cambia también esta página.
 */
const GUIDES: HelpGuide[] = [
  {
    title: "Asignar una orden",
    steps: [
      "Abre Órdenes de trabajo y elige la pestaña «Por asignar».",
      "Toca «Asignar» en la fila de la orden (o dentro de ella). Para varias, márcalas y usa «Asignar a…».",
      "Elige al mecánico. Puede ser de cualquier faena; le avisamos por la app.",
      "Si ya tiene mecánico y hay que cambiarlo, toca «Reasignar».",
    ],
    href: "/mantencion/ot?estado=solicitada",
    linkLabel: "Ir a Por asignar",
  },
  {
    title: "Cerrar una OT (recibir y dar conformidad)",
    steps: [
      "Cuando el mecánico registra la salida del taller, la orden pasa a «Por recibir».",
      "Entra en la orden y toca «Recibir equipo» para registrar que llegó a la faena.",
      "Quien administra el contrato revisa el equipo en faena y toca «Dar conformidad», con la fecha y hora.",
      "Con la conformidad la orden se cierra y sale de «Por conformidad».",
    ],
    href: "/mantencion/ot?estado=trabajo_terminado",
    linkLabel: "Ir a Por recibir",
  },
  {
    title: "Revisar registros firmados",
    steps: [
      "Abre Registros firmados. En «Por revisar» están los que nadie ha revisado todavía.",
      "Abre el registro y revisa la pauta, las lecturas y las fotos.",
      "Si está bien, toca «Marcar revisado». Desde la lista, «Marcar revisado y siguiente» pasa al próximo.",
      "Si algo no cuadra, toca «Observar» y escribe qué hay que revisar. El registro queda en «Observados».",
    ],
    href: "/mantencion/registros?revision=pendiente",
    linkLabel: "Ir a Por revisar",
  },
  {
    title: "Qué hacer con un salto de lectura",
    steps: [
      "En el registro, el aviso «Salto de lectura» dice cuánto subió la lectura frente a la anterior.",
      "Compara con el uso real del equipo. «Ver las lecturas» baja a la lectura y la anterior, en los datos del registro.",
      "Si no cuadra, toca «Observar» y pide la corrección al mecánico.",
      "Si cuadra, marca el registro como revisado.",
    ],
    href: "/mantencion/registros?revision=pendiente",
    linkLabel: "Ir a Por revisar",
  },
  {
    title: "Confirmar el hito de una preventiva",
    steps: [
      "Cuando no está claro qué hito cubrió la preventiva, el registro muestra el aviso «Hito por confirmar».",
      "En ese aviso toca «Confirmar hito».",
      "Elige el hito que cubrió. La opción más cercana viene preseleccionada.",
      "Escribe el motivo (el campo dice cuántos caracteres pide) y toca «Confirmar hito».",
    ],
    href: "/mantencion/registros?revision=pendiente",
    linkLabel: "Ir a Por revisar",
  },
  {
    title: "Resolver una nota de pedido",
    steps: [
      "Abre Notas de pedido. «Pendientes» reúne las notas con líneas por resolver.",
      "Si toda la nota se puede comprar, toca «Aceptar y enviar a compra».",
      "Por línea: «Reservar de bodega» (sólo si la nota tiene orden de trabajo), «Enviar esta línea a compra» o «Rechazar esta línea», con motivo.",
      "Si la nota debe esperar, toca «Poner en espera» y escribe el motivo.",
    ],
    href: "/mantencion/notas-pedido?estado=por_revisar",
    linkLabel: "Ir a Pendientes",
  },
  {
    title: "Crear una OT para un equipo vencido",
    steps: [
      "Abre Equipos y busca el equipo con la pauta «vencida».",
      "En su fila toca «Crear OT». Si ya tiene una orden abierta, la fila muestra «Ver OT» con su folio y no crea otra.",
      "En el diálogo toca «Crear orden». Si aún no sabes quién la hace, deja «Dejar por asignar».",
      "La orden queda en «Por asignar». Sigue con «Asignar una orden».",
    ],
    href: "/mantencion/equipos",
    linkLabel: "Ir a Equipos",
  },
  {
    title: "Instalar la app del mecánico",
    steps: [
      "Abre App del mecánico y toca «Instalar app del mecánico». Aparece un código QR.",
      "El mecánico escanea el QR con su teléfono y abre el enlace.",
      "En Android, entra con Chrome y toca «Instalar app», o el menú ⋮ y «Agregar a la pantalla principal».",
      "En iPhone, entra con Safari, toca «Compartir» y luego «Agregar a inicio». La primera vez necesita señal; después registra sin conexión.",
    ],
    href: "/mantencion/dispositivos",
    linkLabel: "Ir a App del mecánico",
  },
]

export default async function MantencionAyudaPage() {
  try {
    await requireAnyPermission(["mant:records:view_worksite", "mant:records:view_all"])
  } catch {
    redirect("/forbidden")
  }

  return (
    <PageContainer width="form">
      <PageHeader
        title="Ayuda de mantención"
        description="Cómo hacer las tareas del taller, paso a paso, y dónde se hacen."
        breadcrumb={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Mantención" }, { label: "Ayuda" }]}
      />
      <div className="flex flex-col gap-4">
        {GUIDES.map((guide) => (
          <Card key={guide.title} className="flex flex-col gap-3 p-5">
            <h2 className="text-base font-semibold text-[var(--color-text)]">{guide.title}</h2>
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-[var(--color-text-muted)]">
              {guide.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <div>
              <Button variant="secondary" size="sm" asChild>
                <Link href={guide.href}>{guide.linkLabel}</Link>
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </PageContainer>
  )
}
