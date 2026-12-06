"use client"

import { IconWifiOff } from "./icons"

export function Splash({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="scr">
      <div className="splash" role="status">
        <div className="brand"><b>CHOME</b><span className="cap" style={{ fontSize: 11 }}>Mantención</span></div>
        <h1 className="h2" style={{ fontSize: 21 }}>{title}</h1>
        {children ? <p>{children}</p> : null}
        {action}
      </div>
    </div>
  )
}

export const Loading = () => <Splash title="Preparando la app…" />

export const NeedSignal = ({ onRetry }: { onRetry: () => void }) => (
  <Splash title="Necesitas señal para entrar" action={<button type="button" className="btns wide" style={{ maxWidth: 320 }} onClick={onRetry}><IconWifiOff size={16} />Reintentar</button>}>
    La primera vez que entras en este teléfono hace falta señal. Después podrás registrar sin conexión.
  </Splash>
)

/** Hay red, pero la plataforma no contestó a tiempo: la causa es la lentitud, no la falta de señal (UIUX-106). */
export const SlowPlatform = ({ onRetry }: { onRetry: () => void }) => (
  <Splash title="La plataforma está tardando" action={<button type="button" className="btns wide" style={{ maxWidth: 320 }} onClick={onRetry}>Reintentar</button>}>
    Tu teléfono tiene señal, pero la plataforma no contestó a tiempo. Espera un momento y vuelve a intentar.
  </Splash>
)

export const NoPermission = () => (
  <Splash title="Sin acceso a la app">Tu cuenta no tiene permiso para usar la app de mantención. Avisa a tu jefatura.</Splash>
)

export const Revoked = ({ onSignIn }: { onSignIn: () => void }) => (
  <Splash title="Acceso revocado" action={<button type="button" className="btns wide" style={{ maxWidth: 320 }} onClick={onSignIn}>Entrar de nuevo</button>}>
    Jefatura desconectó tu acceso. Entra de nuevo con tu correo y contraseña.
  </Splash>
)

/** Un fallo al abrir: la PWA instalada no tiene botón de recargar, así que «Reintentar» va en la pantalla (UI-APP-4). */
export const Broken = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <Splash title="No pudimos abrir la app" action={<button type="button" className="btns wide" style={{ maxWidth: 320 }} onClick={onRetry}>Reintentar</button>}>
    {message}
  </Splash>
)
