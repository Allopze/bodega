import type { Metadata, Viewport } from "next"

/**
 * Lo que hace de `/mi` una app instalable: su manifiesto, su nombre y su ícono en la pantalla de inicio. Lo llevan todas
 * sus pantallas, también la de entrar, para que el teléfono tome los mismos aunque se agregue desde ahí.
 */
export const MI_APP_METADATA: Metadata = {
  title: "Mis vacaciones y permisos",
  description: "Tus vacaciones, permisos y documentos.",
  manifest: "/mi-manifest.json",
  applicationName: "Mi Chome",
  appleWebApp: { capable: true, title: "Mi Chome", statusBarStyle: "default" },
  icons: { apple: "/mi-icon-192.png", icon: "/mi-icon-192.png" },
}

export const MI_APP_VIEWPORT: Viewport = {
  themeColor: "#f4f3f3",
  width: "device-width",
  initialScale: 1,
}
