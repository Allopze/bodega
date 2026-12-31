// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { renderHook, act } from "@testing-library/react"
import { useLogin } from "@/lib/hooks/use-login"
import { getProviders, signIn } from "next-auth/react"
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query"
import * as React from "react"
import type { Mock } from "vitest"

// Mock next-auth/react
vi.mock("next-auth/react", () => ({
  signIn: vi.fn(),
  getProviders: vi.fn(),
}))

// Mock next/navigation
const mockPush = vi.fn()
const mockRefresh = vi.fn()
const mockGet = vi.fn()
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
  }),
  useSearchParams: () => ({
    get: mockGet,
  }),
}))

const signInMock = signIn as unknown as Mock
const getProvidersMock = getProviders as unknown as Mock

// Wrapper for QueryClientProvider
const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
      mutations: {
        retry: false,
      },
    },
  })
  const QueryWrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )
  QueryWrapper.displayName = "QueryWrapper"
  return QueryWrapper
}

describe("useLogin hook", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGet.mockReturnValue(null)
    getProvidersMock.mockResolvedValue({ credentials: {} })
  })
  afterEach(() => onlineManager.setOnline(true))

  // Sin poder leer los proveedores, `signIn` manda la página a `/api/auth/error`: se pierden lo escrito y el destino.
  it.each([
    ["no pasan datos", () => getProvidersMock.mockResolvedValue(null)],
    ["se corta a medias", () => signInMock.mockRejectedValue(new TypeError("Failed to fetch"))],
    ["se corta justo entre las dos consultas", () => signInMock.mockResolvedValue(undefined)],
    ["el teléfono sabe que está sin conexión", () => { onlineManager.setOnline(false); getProvidersMock.mockResolvedValue(null) }],
  ])("si %s lo dice y no sale de la pantalla", async (_when, cut) => {
    cut()
    const { result } = renderHook(() => useLogin(), { wrapper: createWrapper() })
    let mutationResult
    await act(async () => {
      mutationResult = await result.current.mutateAsync({ email: "a@example.com", password: "password123" })
    })
    expect(mutationResult).toEqual({ ok: false, error: "No pudimos conectarnos. Revisa la señal y vuelve a intentarlo." })
    expect(mockPush).not.toHaveBeenCalled()
  })

  it.each([[null, "/mi"], ["/mi/solicitudes/a-1", "/mi/solicitudes/a-1"]])("en una app con ingreso propio, con destino %s entra a %s", async (callbackUrl, target) => {
    signInMock.mockResolvedValue({ ok: true, error: null } as never)
    mockGet.mockReturnValue(callbackUrl)
    const { result } = renderHook(() => useLogin("/mi"), { wrapper: createWrapper() })
    await act(async () => { await result.current.mutateAsync({ email: "a@example.com", password: "password123" }) })
    expect(mockPush).toHaveBeenCalledWith(target)
  })

  it("sin datos ni siquiera llama a signIn", async () => {
    getProvidersMock.mockResolvedValue(null)
    const { result } = renderHook(() => useLogin(), { wrapper: createWrapper() })
    await act(async () => { await result.current.mutateAsync({ email: "a@example.com", password: "password123" }) })
    expect(signIn).not.toHaveBeenCalled()
  })

  it("handles successful login", async () => {
    signInMock.mockResolvedValue({ ok: true, error: null } as never)
    mockGet.mockReturnValue("/dashboard")

    const { result } = renderHook(() => useLogin(), { wrapper: createWrapper() })

    let mutationResult
    await act(async () => {
      mutationResult = await result.current.mutateAsync({
        email: "test@example.com",
        password: "password123",
      })
    })

    expect(signIn).toHaveBeenCalledWith("credentials", {
      email: "test@example.com",
      password: "password123",
      redirect: false,
    })
    expect(mockPush).toHaveBeenCalledWith("/dashboard")
    expect(mockRefresh).toHaveBeenCalled()
    expect(mutationResult).toEqual({ ok: true })
  })

  it("sin callbackUrl entra por «/», que decide el aterrizaje por permisos (M10)", async () => {
    signInMock.mockResolvedValue({ ok: true, error: null } as never)
    mockGet.mockReturnValue(null)

    const { result } = renderHook(() => useLogin(), { wrapper: createWrapper() })
    await act(async () => {
      await result.current.mutateAsync({ email: "mecanico@example.com", password: "password123" })
    })

    expect(mockPush).toHaveBeenCalledWith("/")
  })

  it("con un callbackUrl explícito, ese destino manda", async () => {
    signInMock.mockResolvedValue({ ok: true, error: null } as never)
    mockGet.mockReturnValue("/mantencion/ot")

    const { result } = renderHook(() => useLogin(), { wrapper: createWrapper() })
    await act(async () => {
      await result.current.mutateAsync({ email: "a@example.com", password: "password123" })
    })

    expect(mockPush).toHaveBeenCalledWith("/mantencion/ot")
  })

  // Auth.js pone siempre «CredentialsSignin» en `error`; el motivo propio de `lib/auth/auth.ts` viaja en `code`.
  it("maps ip_rate_limited error correctly", async () => {
    signInMock.mockResolvedValue({ ok: true, error: "CredentialsSignin", code: "ip_rate_limited" } as never)

    const { result } = renderHook(() => useLogin(), { wrapper: createWrapper() })

    let mutationResult
    await act(async () => {
      mutationResult = await result.current.mutateAsync({
        email: "test@example.com",
        password: "password123",
      })
    })

    expect(mutationResult).toEqual({
      ok: false,
      error: "Demasiados intentos desde esta conexión a internet. Espera 15 minutos antes de intentarlo de nuevo.",
    })
    expect(mockPush).not.toHaveBeenCalled()
  })

  it("maps email_rate_limited error correctly", async () => {
    signInMock.mockResolvedValue({ ok: true, error: "CredentialsSignin", code: "email_rate_limited" } as never)

    const { result } = renderHook(() => useLogin(), { wrapper: createWrapper() })

    let mutationResult
    await act(async () => {
      mutationResult = await result.current.mutateAsync({
        email: "test@example.com",
        password: "password123",
      })
    })

    expect(mutationResult).toEqual({
      ok: false,
      error: "Esta cuenta ha sido bloqueada temporalmente. Espera 15 minutos antes de intentarlo de nuevo.",
    })
  })

  it("maps CredentialsSignin error correctly", async () => {
    signInMock.mockResolvedValue({ ok: true, error: "CredentialsSignin", code: "credentials" } as never)

    const { result } = renderHook(() => useLogin(), { wrapper: createWrapper() })

    let mutationResult
    await act(async () => {
      mutationResult = await result.current.mutateAsync({
        email: "test@example.com",
        password: "password123",
      })
    })

    expect(mutationResult).toEqual({
      ok: false,
      error: "Correo o contraseña incorrectos.",
    })
  })

  it("maps other errors to a generic message", async () => {
    signInMock.mockResolvedValue({ ok: true, error: "Configuration", code: undefined } as never)

    const { result } = renderHook(() => useLogin(), { wrapper: createWrapper() })

    let mutationResult
    await act(async () => {
      mutationResult = await result.current.mutateAsync({
        email: "test@example.com",
        password: "password123",
      })
    })

    expect(mutationResult).toEqual({
      ok: false,
      error: "No pudimos iniciar sesión. Intenta nuevamente.",
    })
  })
})
