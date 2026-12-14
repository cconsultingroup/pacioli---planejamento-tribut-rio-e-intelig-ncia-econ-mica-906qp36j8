/* Confirmação de e-mail: acessada pelo link do e-mail de verificação (/confirmar-email?token=...).
   Chama o confirmVerification nativo do PocketBase; em caso de sucesso, leva ao login.
   Token inválido/expirado permite pedir um novo link para o mesmo e-mail. */
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import logo from '@/planejamento/assets/logo-consulting.png'

type Estado = 'confirmando' | 'confirmado' | 'erro'

export default function ConfirmarEmail() {
  const nav = useNavigate()
  const [busca] = useSearchParams()
  const token = busca.get('token') || ''
  const [estado, setEstado] = useState<Estado>('confirmando')
  const [reenviar, setReenviar] = useState(false)
  const [email, setEmail] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [reenviado, setReenviado] = useState(false)
  const [reenvioErro, setReenvioErro] = useState(false)

  // Tenta confirmar uma única vez ao montar, com o token da URL.
  useEffect(() => {
    if (!token) {
      setEstado('erro')
      return
    }
    pb.collection('users')
      .confirmVerification(token)
      .then(() => {
        setEstado('confirmado')
        setTimeout(() => nav('/login', { replace: true }), 2500)
      })
      .catch(() => setEstado('erro'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function pedirNovo(ev: React.FormEvent) {
    ev.preventDefault()
    setReenvioErro(false)
    setEnviando(true)
    try {
      await pb.collection('users').requestVerification(email.trim().toLowerCase())
      setReenviado(true)
    } catch {
      setReenvioErro(true)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-[hsl(var(--lateral))] p-4">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <img
            src={logo}
            alt="C Consulting Group"
            className="h-12 w-auto max-w-[280px] object-contain drop-shadow"
          />
          <div className="text-[11px] font-semibold uppercase tracking-[0.25em] text-[hsl(var(--lateral-texto))]">
            Pacioli · Planejamento Tributário e Inteligência Econômica
          </div>
        </div>
        <div className="space-y-4 rounded-2xl bg-card p-6 text-card-foreground shadow-xl">
          <h1 className="text-xl font-bold">Confirmar e-mail</h1>

          {estado === 'confirmando' && (
            <p className="rounded-md bg-muted px-3 py-2 text-sm">Confirmando seu e-mail…</p>
          )}

          {estado === 'confirmado' && (
            <div className="space-y-3">
              <p className="rounded-md bg-muted px-3 py-2 text-sm">
                E-mail confirmado! Sua conta está ativa. Você será levado para o login…
              </p>
              <Link to="/login" className="block text-center text-sm underline">
                Ir para o login
              </Link>
            </div>
          )}

          {estado === 'erro' && !reenviar && (
            <div className="space-y-3">
              <p className="rounded-md bg-risco/10 px-3 py-2 text-sm text-risco">
                Não foi possível confirmar o e-mail. O link pode ser inválido, já ter sido usado ou
                estar expirado.
              </p>
              <Button type="button" className="w-full" onClick={() => setReenviar(true)}>
                Pedir um novo link
              </Button>
              <Link to="/login" className="block text-center text-sm underline">
                Voltar ao login
              </Link>
            </div>
          )}

          {estado === 'erro' && reenviar && (
            <div className="space-y-3">
              {reenviado ? (
                <>
                  <p className="rounded-md bg-muted px-3 py-2 text-sm">
                    Se este e-mail estiver cadastrado e ainda não confirmado, você receberá um novo
                    link de confirmação. Verifique também a caixa de spam.
                  </p>
                  <Link to="/login" className="block text-center text-sm underline">
                    Voltar ao login
                  </Link>
                </>
              ) : (
                <form onSubmit={pedirNovo} className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Informe o e-mail cadastrado para receber um novo link de confirmação.
                  </p>
                  <label className="block space-y-1.5 text-sm font-medium">
                    <span>E-mail cadastrado</span>
                    <Input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      autoFocus
                    />
                  </label>
                  {reenvioErro && (
                    <p className="rounded-md bg-risco/10 px-3 py-2 text-sm text-risco">
                      Não foi possível enviar agora. Tente novamente.
                    </p>
                  )}
                  <Button type="submit" className="w-full" disabled={enviando}>
                    {enviando ? 'Enviando…' : 'Enviar novo link'}
                  </Button>
                  <Link to="/login" className="block text-center text-sm underline">
                    Voltar ao login
                  </Link>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
