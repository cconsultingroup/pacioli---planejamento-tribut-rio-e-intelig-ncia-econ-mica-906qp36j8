// Aba "0. Questionário do cliente" — gera, envia, registra respostas da equipe e aplica ao perfil.
// Estados: sem questionário (gerar) → rascunho (revisar/enviar) → enviado (cobrar/registrar) → respondido (aplicar).
import { useEffect, useState } from 'react'
import { ClipboardCopy, Mail, RefreshCw, Send, Trash2 } from 'lucide-react'
import { Button } from '@/planejamento/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/planejamento/ui/card'
import { Input } from '@/planejamento/ui/input'
import { Aviso, classeSelect, dataFmt } from '@/planejamento/components/comuns'
import { pedir } from '@/planejamento/lib/dados'
import type { QuestionarioDetalhe, QuestionarioResumo } from '@/planejamento/lib/perguntas'
import {
  COR_ESTADO,
  NOME_BLOCO,
  NOME_ESTADO,
  agruparPorBloco,
  progresso,
  valorTexto,
} from '@/planejamento/lib/perguntas'
import type { Planejamento } from '@/planejamento/lib/tipos'

interface EnviarResposta {
  ok: boolean
  link: string
  prazo: string
  whatsapp: string
  emailOk: boolean | null
}

interface AplicarResultado {
  ok: boolean
  aplicados: number
  conflitos: { campo: string; atual: unknown; nova: unknown }[]
  perfil: Record<string, unknown>
}

const SITE = 'https://pacioli-planejamento-tributario-e-inteli-020cf--preview.goskip.app'

export function AbaQuestionario({ pl }: { pl: Planejamento }) {
  const [q, setQ] = useState<QuestionarioDetalhe | null>(null)
  const [resumo, setResumo] = useState<QuestionarioResumo | null>(null)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [email, setEmail] = useState('')
  const [telefone, setTelefone] = useState('')
  const [nomeContato, setNomeContato] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [conflitos, setConflitos] = useState<AplicarResultado['conflitos']>([])
  const [respostaForm, setRespostaForm] = useState<
    Record<string, { valor: unknown; soube: boolean }>
  >({})

  const carregar = () => {
    setErro('')
    pedir<QuestionarioResumo[]>(`/backend/v1/pt/questionarios`)
      .then((lista) => {
        const meu = lista.find((x) => x.planejamento === pl.id) || null
        setResumo(meu)
        if (meu)
          return pedir<QuestionarioDetalhe>(`/backend/v1/pt/questionarios/${meu.id}`).then(setQ)
        setQ(null)
      })
      .catch((e) => setErro((e as Error).message))
  }
  useEffect(() => {
    carregar()
  }, [pl.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function gerar() {
    setOcupado('gerar')
    setErro('')
    try {
      const r = await pedir<{
        ok: boolean
        existente?: boolean
        id?: string
        perguntas?: number
        avisos?: string[]
      }>(`/backend/v1/pt/questionarios`, {
        method: 'POST',
        body: JSON.stringify({ planejamento: pl.id }),
      })
      setAviso(
        r.existente
          ? 'Já existe um questionário ativo para este planejamento.'
          : `Questionário gerado com ${r.perguntas} perguntas${r.avisos?.length ? ' — ' + r.avisos.join(' ') : ''}.`,
      )
      carregar()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setOcupado('')
    }
  }

  async function enviar() {
    if (!q) return
    setOcupado('enviar')
    setErro('')
    try {
      const r = await pedir<EnviarResposta>(`/backend/v1/pt/questionarios/${q.id}/enviar`, {
        method: 'POST',
        body: JSON.stringify({ email, telefone, nome_contato: nomeContato }),
      })
      setWhatsapp(r.whatsapp)
      setAviso(
        r.emailOk === true
          ? `E-mail enviado e link válido até ${dataFmt(r.prazo)}.`
          : r.emailOk === false
            ? 'E-mail NÃO foi enviado (SMTP indisponível) — o link foi gerado; copie o texto do WhatsApp.'
            : `Link gerado (válido até ${dataFmt(r.prazo)}). Configure o e-mail do destinatário.`,
      )
      carregar()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setOcupado('')
    }
  }

  async function acao(
    url: string,
    msgOk: (r: { whatsapp?: string; link?: string; prazo?: string }) => string,
  ) {
    setOcupado(url)
    setErro('')
    try {
      const r = await pedir<{ whatsapp?: string; link?: string; prazo?: string }>(url, {
        method: 'POST',
        body: '{}',
      })
      setAviso(msgOk(r))
      if (r.whatsapp) setWhatsapp(r.whatsapp)
      carregar()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setOcupado('')
    }
  }

  async function registrarEquipe() {
    if (!q) return
    const itens = Object.entries(respostaForm).map(([perguntaId, v]) => ({
      perguntaId,
      valor: v.valor,
      soube: v.soube,
    }))
    if (!itens.length) return setErro('Preencha ao menos uma resposta antes de salvar.')
    setOcupado('responder')
    setErro('')
    try {
      const r = await pedir<{
        ok: boolean
        salvas: number
        respondidas: number
        total: number
        estado: string
      }>(`/backend/v1/pt/questionarios/${q.id}/responder`, {
        method: 'POST',
        body: JSON.stringify({ respostas: itens }),
      })
      setAviso(
        `${r.salvas} resposta(s) registrada(s) pela equipe. Estado: ${NOME_ESTADO[r.estado] || r.estado}.`,
      )
      setRespostaForm({})
      carregar()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setOcupado('')
    }
  }

  async function aplicarAoPerfil() {
    if (!q) return
    setOcupado('aplicar')
    setErro('')
    try {
      const r = await pedir<AplicarResultado>(`/backend/v1/pt/questionarios/${q.id}/aplicar`, {
        method: 'POST',
        body: '{}',
      })
      setConflitos(r.conflitos || [])
      setAviso(
        r.conflitos?.length
          ? `${r.aplicados} campos aplicados ao perfil. ${r.conflitos.length} conflito(s) não aplicado(s) — valores já existentes prevalecem (liste abaixo).`
          : `${r.aplicados} campos aplicados ao perfil. Rode a triagem (aba 3) para ver o efeito.`,
      )
      carregar()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setOcupado('')
    }
  }

  const prog = q ? progresso(q.perguntas, q.respostas) : null
  const estado = q?.estado || ''
  const prazoVencido =
    !!q?.prazo && !!q?.enviado_em && new Date(q.prazo) < new Date() && estado === 'enviado'

  return (
    <div className="space-y-5">
      {erro && <Aviso tom="risco">{erro}</Aviso>}
      {aviso && <Aviso tom="info">{aviso}</Aviso>}

      {/* ------- sem questionário ------- */}
      {!q && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Questionário do cliente</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Gere o questionário personalizado desta empresa: o sistema compara o que já sabe
              (cadastro, servidor fiscal e perfil atual) e pergunta só o que falta. Cada
              questionário tem um link único para o cliente responder sem senha, e a equipe também
              pode registrar as respostas colhidas por telefone ou reunião.
            </p>
            <Button onClick={gerar} disabled={ocupado === 'gerar'}>
              {ocupado === 'gerar' ? 'Gerando…' : 'Gerar questionário'}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* ------- com questionário ------- */}
      {q && (
        <>
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">
                Questionário — {NOME_ESTADO[estado] || estado}
              </CardTitle>
              <div className="flex gap-2">
                {(estado === 'rascunho' || (estado === 'enviado' && !prazoVencido)) && (
                  <Button size="sm" onClick={enviar} disabled={ocupado === 'enviar'}>
                    <Send /> {estado === 'rascunho' ? 'Enviar ao cliente' : 'Reenviar'}
                  </Button>
                )}
                {estado === 'enviado' && prazoVencido && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      acao(
                        `/backend/v1/pt/questionarios/${q.id}/reenviar`,
                        (r) => `Link renovado até ${dataFmt(r.prazo)}.`,
                      )
                    }
                  >
                    <RefreshCw /> Renovar link
                  </Button>
                )}
                {estado !== 'cancelado' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      acao(
                        `/backend/v1/pt/questionarios/${q.id}/cancelar`,
                        () => 'Questionário cancelado — o link público deixa de funcionar.',
                      )
                    }
                  >
                    <Trash2 /> Cancelar
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">
                    Perguntas
                  </div>
                  <div className="font-display text-xl font-bold tabular-nums">
                    {prog?.total ?? '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">
                    Respondidas
                  </div>
                  <div className="font-display text-xl font-bold tabular-nums">
                    {prog?.respondidas ?? '—'}{' '}
                    {prog && (
                      <span className="text-sm font-normal text-muted-foreground">
                        ({prog.pct}%)
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">Prazo</div>
                  <div className={prazoVencido ? 'font-semibold text-risco' : ''}>
                    {q.prazo ? dataFmt(q.prazo) : '—'} {prazoVencido && '(vencido)'}
                  </div>
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">Link</div>
                  <div className="truncate">
                    {q.estado !== 'rascunho' ? (
                      <a
                        className="text-primary hover:underline"
                        href={SITE + '/q/' + q.token}
                        target="_blank"
                        rel="noreferrer"
                      >
                        /q/{q.token.slice(0, 8)}…
                      </a>
                    ) : (
                      <span className="text-muted-foreground">gerado no envio</span>
                    )}
                  </div>
                </div>
              </div>
              {q.estado !== 'rascunho' && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">Link completo:</span>
                  <code className="max-w-full truncate rounded bg-muted px-2 py-1 text-xs">
                    {SITE + '/q/' + q.token}
                  </code>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigator.clipboard?.writeText(SITE + '/q/' + q.token)}
                  >
                    <ClipboardCopy /> Copiar
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* ------- envio (e-mail/whatsapp) ------- */}
          {(estado === 'rascunho' || estado === 'enviado' || estado === 'respondido_parcial') && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Enviar ao cliente</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid gap-3 md:grid-cols-3">
                  <label className="block space-y-1">
                    <span className="font-medium">E-mail do contato</span>
                    <Input
                      type="email"
                      value={email || q.email_destino}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="financeiro@empresa.com.br"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium">WhatsApp (texto para a caixa do Disparo)</span>
                    <Input
                      value={telefone || q.telefone_destino}
                      onChange={(e) => setTelefone(e.target.value)}
                      placeholder="(81) 9…"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium">Nome do contato</span>
                    <Input
                      value={nomeContato}
                      onChange={(e) => setNomeContato(e.target.value)}
                      placeholder="João"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={enviar} disabled={ocupado === 'enviar'}>
                    <Mail /> Enviar e-mail com o link
                  </Button>
                  {estado !== 'rascunho' && (
                    <Button
                      variant="outline"
                      onClick={() =>
                        acao(
                          `/backend/v1/pt/questionarios/${q.id}/cobrar`,
                          (r) => 'Texto de cobrança gerado abaixo — copie para o WhatsApp.',
                        )
                      }
                    >
                      Gerar texto de cobrança
                    </Button>
                  )}
                </div>
                {whatsapp && (
                  <div className="space-y-2">
                    <span className="font-medium">
                      Texto pronto para o WhatsApp (copiar e colar na caixa do Disparo):
                    </span>
                    <textarea
                      className="h-28 w-full rounded-md border border-input bg-background p-3 text-sm shadow-sm"
                      readOnly
                      value={whatsapp}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigator.clipboard?.writeText(whatsapp)}
                    >
                      <ClipboardCopy /> Copiar texto
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* ------- respostas ------- */}
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">Perguntas e respostas</CardTitle>
              {(estado === 'enviado' || estado === 'respondido_parcial') && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={registrarEquipe}
                  disabled={ocupado === 'responder'}
                >
                  Registrar respostas da equipe
                </Button>
              )}
              {estado === 'respondido' && (
                <Button size="sm" onClick={aplicarAoPerfil} disabled={ocupado === 'aplicar'}>
                  {ocupado === 'aplicar' ? 'Aplicando…' : 'Aplicar respostas ao perfil'}
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {conflitos.length > 0 && (
                <Aviso tom="aviso">
                  {conflitos.length} campo(s) com conflito não aplicado(s):{' '}
                  {conflitos.map((c) => c.campo).join(', ')} — o valor já existente no perfil
                  prevalece. Ajuste manualmente na aba 1 se quiser usar o valor novo.
                </Aviso>
              )}
              {agruparPorBloco(q.perguntas).map(([bloco, itens]) => (
                <div key={bloco} className="space-y-2">
                  <div className="font-display text-sm font-bold uppercase tracking-wide text-muted-foreground">
                    {NOME_BLOCO[bloco] || bloco}
                  </div>
                  {itens.map((p) => {
                    const r = q.respostas[p.id]
                    const edit = respostaForm[p.id]
                    return (
                      <div key={p.id} className="rounded-lg border p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium">
                              {p.requerido && <span className="text-risco">*</span>} {p.label}
                            </div>
                            {p.ajuda && (
                              <div className="text-xs text-muted-foreground">{p.ajuda}</div>
                            )}
                          </div>
                          <div className="shrink-0 text-right">
                            <BadgeEstado estado={estado} />
                            {r && (
                              <div className="mt-1 text-xs text-muted-foreground">
                                {valorTexto(p, r)}
                                {r.origem === 'equipe' && r.respondidoPor
                                  ? ` · por ${r.respondidoPor}`
                                  : ' · cliente'}
                              </div>
                            )}
                          </div>
                        </div>
                        {(estado === 'enviado' || estado === 'respondido_parcial') && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <CampoResposta
                              p={p}
                              valor={edit?.valor ?? r?.valor ?? null}
                              soube={edit?.soube ?? r?.soube ?? true}
                              aoMudar={(valor, soube) =>
                                setRespostaForm((f) => ({ ...f, [p.id]: { valor, soube } }))
                              }
                            />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

function BadgeEstado({ estado }: { estado: string }) {
  const cor = COR_ESTADO[estado]
  return (
    <span
      className={
        'inline-block rounded-full px-2 py-0.5 text-xs ' +
        (cor === 'ok'
          ? 'bg-ok/10 text-ok'
          : cor === 'info'
            ? 'bg-primary/10 text-primary'
            : cor === 'aviso'
              ? 'bg-aviso/10 text-aviso'
              : cor === 'risco'
                ? 'bg-risco/10 text-risco'
                : 'bg-secondary text-secondary-foreground')
      }
    >
      {NOME_ESTADO[estado] || estado}
    </span>
  )
}

/** Campo de resposta da equipe (inline na lista de perguntas). */
function CampoResposta({
  p,
  valor,
  soube,
  aoMudar,
}: {
  p: { id: string; label: string; tipo: string; opcoes?: { valor: string; label: string }[] | null }
  valor: unknown
  soube: boolean
  aoMudar: (valor: unknown, soube: boolean) => void
}) {
  const common =
    'h-8 w-full max-w-sm rounded-md border border-input bg-background px-2 text-sm shadow-sm'
  if (p.tipo === 'sim_nao')
    return (
      <div className="flex gap-1">
        {[
          [true, 'Sim'],
          [false, 'Não'],
        ].map(([v, t]) => (
          <button
            key={String(v)}
            type="button"
            onClick={() => aoMudar(v, true)}
            className={
              'px-3 py-1 text-xs transition-colors ' +
              (valor === v ? 'bg-primary text-white' : 'border border-input hover:bg-accent')
            }
          >
            {t}
          </button>
        ))}
        <button
          type="button"
          onClick={() => aoMudar(null, false)}
          className={
            'px-3 py-1 text-xs ' +
            (soube === false ? 'bg-muted text-white' : 'border border-input hover:bg-accent')
          }
        >
          Não sei
        </button>
      </div>
    )
  if (p.tipo === 'select')
    return (
      <select
        className={classeSelect}
        value={String(valor ?? '')}
        onChange={(e) => aoMudar(e.target.value, true)}
      >
        <option value="">—</option>
        {(p.opcoes || []).map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.label}
          </option>
        ))}
      </select>
    )
  if (p.tipo === 'setores' || p.tipo === 'operacoes') {
    const marcados = Array.isArray(valor) ? (valor as string[]) : []
    return (
      <div className="flex flex-wrap gap-2">
        {(p.opcoes || []).map((o) => (
          <button
            key={o.valor}
            type="button"
            onClick={() =>
              aoMudar(
                marcados.includes(o.valor)
                  ? marcados.filter((x) => x !== o.valor)
                  : [...marcados, o.valor],
                true,
              )
            }
            className={
              'rounded-full border px-2 py-0.5 text-xs ' +
              (marcados.includes(o.valor)
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-input hover:bg-accent')
            }
          >
            {o.label}
          </button>
        ))}
      </div>
    )
  }
  if (p.tipo === 'textarea')
    return (
      <textarea
        className="h-20 w-full max-w-lg rounded-md border border-input bg-background p-2 text-sm shadow-sm"
        value={String(valor ?? '')}
        onChange={(e) => aoMudar(e.target.value, true)}
      />
    )
  return (
    <input
      className={common}
      value={String(valor ?? '')}
      onChange={(e) => aoMudar(e.target.value, true)}
      placeholder={p.tipo === 'moeda' ? 'R$' : p.tipo === 'data' ? 'AAAA-MM-DD' : ''}
    />
  )
}
