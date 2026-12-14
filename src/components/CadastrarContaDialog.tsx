/* Diálogo "Criar conta" da tela de login: nome, e-mail e senha. Cria o registro na coleção
   users do PocketBase via SDK e dispara o e-mail de confirmação (requestVerification).
   Depois do cadastro, pede para confirmar o e-mail antes de logar. */
import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export default function CadastrarContaDialog({
  aberto,
  onAbertoChange,
  emailInicial,
}: {
  aberto: boolean
  onAbertoChange: (aberto: boolean) => void
  emailInicial: string
}) {
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [confirmar, setConfirmar] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [cadastrado, setCadastrado] = useState(false)
  const [erro, setErro] = useState('')

  function mudarAberto(v: boolean) {
    onAbertoChange(v)
    if (v) {
      setNome('')
      setEmail(emailInicial)
      setSenha('')
      setConfirmar('')
      setErro('')
      setCadastrado(false)
    }
  }

  useEffect(() => {
    if (aberto) setEmail(emailInicial)
  }, [aberto, emailInicial])

  async function cadastrar(ev: React.FormEvent) {
    ev.preventDefault()
    setErro('')
    const emailFmt = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailFmt)) return setErro('Informe um e-mail válido.')
    if (senha.length < 8) return setErro('A senha precisa ter pelo menos 8 caracteres.')
    if (senha !== confirmar) return setErro('As senhas não conferem.')
    setEnviando(true)
    try {
      await pb.collection('users').create({
        name: nome.trim(),
        email: emailFmt,
        password: senha,
        passwordConfirm: senha,
      })
      // Garante o disparo do e-mail de confirmação (o create não envia por padrão).
      try {
        await pb.collection('users').requestVerification(emailFmt)
      } catch {
        // Se falhar o reenvio, o usuário ainda pode pedir outro link no login.
      }
      setCadastrado(true)
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      if (msg.includes('email')) {
        setErro('Já existe uma conta com este e-mail. Tente entrar ou redefinir a senha.')
      } else if (msg.includes('password')) {
        setErro('A senha não foi aceita: use pelo menos 8 caracteres.')
      } else {
        setErro('Não foi possível criar a conta agora. Tente novamente.')
      }
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={mudarAberto}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Criar conta</DialogTitle>
          <DialogDescription>
            {cadastrado
              ? 'Sua conta foi criada. Falta só confirmar o e-mail.'
              : 'Preencha seus dados para criar o seu acesso. Você confirmará o e-mail em seguida.'}
          </DialogDescription>
        </DialogHeader>
        {cadastrado ? (
          <div className="space-y-4">
            <p className="rounded-md bg-muted px-3 py-2 text-sm">
              Enviamos um link de confirmação para <strong>{email.trim().toLowerCase()}</strong>.
              Abra o e-mail, confirme a conta e depois volte aqui para entrar. Verifique também a
              caixa de spam.
            </p>
            <DialogFooter>
              <Button type="button" onClick={() => onAbertoChange(false)}>
                Voltar ao login
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={cadastrar} className="space-y-4">
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Nome</span>
              <Input
                autoComplete="name"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                required
                autoFocus
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              <span>E-mail</span>
              <Input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Senha (mínimo de 8 caracteres)</span>
              <Input
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                required
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Confirmar senha</span>
              <Input
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={confirmar}
                onChange={(e) => setConfirmar(e.target.value)}
                required
              />
            </label>
            {erro && <p className="rounded-md bg-risco/10 px-3 py-2 text-sm text-risco">{erro}</p>}
            <DialogFooter>
              <Button type="submit" className="w-full" disabled={enviando}>
                {enviando ? 'Criando…' : 'Criar conta'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
