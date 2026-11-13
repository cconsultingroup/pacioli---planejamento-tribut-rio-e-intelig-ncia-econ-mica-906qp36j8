// Acesso público às rotas do questionário (/q/{token}) — sem sessão, sem dependência do PocketBase SDK.
// O PocketBase SDK do app exige autenticação para várias operações; aqui é fetch puro contra a API.
const BASE = (window as unknown as { __POCKETBASE_URL__?: string }).__POCKETBASE_URL__ || ''

function url(u: string) {
  // Mesma origem em produção/preview; VITE_POCKETBASE_URL no dev local.
  return BASE && !u.startsWith('/backend') ? BASE + u : u
}

export async function pedirPublico<T>(u: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url(u), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  })
  const corpo = await r.json().catch(() => ({}))
  if (!r.ok) {
    const c = corpo as { erro?: string; message?: string }
    throw new Error(c.erro || c.message || r.statusText)
  }
  return corpo as T
}
