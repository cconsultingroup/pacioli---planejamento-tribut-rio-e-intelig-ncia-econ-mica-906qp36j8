// Página pública do questionário (/q/{token}) — o cliente responde sem senha.
// Autosave: cada resposta é salva sozinha no servidor; "Concluir" só confirma o fim.
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Aviso } from '@/planejamento/components/comuns'
import { classeSelect, classeTexto } from '@/planejamento/components/comuns'
import { pedirPublico } from '@/planejamento/lib/publico'

interface Opcao {
  valor: string
  label: string
}
interface Pergunta {
  id: string
  bloco: string
  ordem: number
  label: string
  tipo: string
  opcoes: Opcao[] | null
  unidade: string | null
  ajuda: string
  requerido: boolean
  prefill: { valor: unknown; fonte: string; data: string } | null
}
interface Resposta {
  valor: unknown
  soube: boolean
  respondidoEm: string
}
interface QPublico {
  empresa: string
  cnpj: string
  estado: string
  prazo: string
  perguntas: Pergunta[]
  respostas: Record<string, Resposta>
  total: number
  respondidas: number
}

const NOME_BLOCO: Record<string, string> = {
  triagem: '1. Sobre a empresa',
  regime: '2. Regime de tributação',
  setor: '3. Setores em que atua',
  operacoes: '4. Operações',
  societario: '5. Societário e patrimônio',
  transicao: '6. Transição 2026→2033',
}
const ORDEM_BLOCO = ['triagem', 'regime', 'setor', 'operacoes', 'societario', 'transicao']

export default function QPublico() {
  const { token = '' } = useParams()
  const [q, setQ] = useState<QPublico | null>(null)
  const [erro, setErro] = useState('')
  const [salvandoMsg, setSalvandoMsg] = useState('')
  const [finalizado, setFinalizado] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [local, setLocal] = useState<Record<string, { valor: unknown; soube: boolean }>>({})

  useEffect(() => {
    pedirPublico<QPublico>(`/backend/v1/pt/qpublico/${token}`)
      .then((d) => {
        setQ(d)
        const init: Record<string, { valor: unknown; soube: boolean }> = {}
        for (const [k, v] of Object.entries(d.respostas || {}))
          init[k] = { valor: v.valor, soube: v.soube }
        setLocal(init)
      })
      .catch((e) => setErro((e as Error).message))
  }, [token])

  async function salvarPergunta(p: Pergunta, valor: unknown, soube: boolean) {
    setLocal((l) => ({ ...l, [p.id]: { valor, soube } }))
    setSalvandoMsg('Salvando…')
    try {
      const r = await pedirPublico<{ respondidas: number; total: number }>(
        `/backend/v1/pt/qpublico/${token}`,
        {
          method: 'POST',
          body: JSON.stringify({ respostas: [{ perguntaId: p.id, valor, soube }] }),
        },
      )
      setSalvandoMsg(`Salvo (${r.respondidas}/${r.total})`)
      setQ((x) => (x ? { ...x, respondidas: r.respondidas, total: r.total } : x))
    } catch (e) {
      setSalvandoMsg('Não foi possível salvar — tente novamente.')
    }
  }

  async function concluir() {
    setEnviando(true)
    try {
      await pedirPublico(`/backend/v1/pt/qpublico/${token}`, {
        method: 'POST',
        body: JSON.stringify({
          respostas: Object.entries(local).map(([perguntaId, v]) => ({
            perguntaId,
            valor: v.valor,
            soube: v.soube,
          })),
        }),
      })
      setFinalizado(true)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setEnviando(false)
    }
  }

  if (erro)
    return (
      <div className="mx-auto max-w-xl p-8">
        <Aviso tom="risco">{erro}</Aviso>
        <p className="mt-4 text-sm text-muted-foreground">
          Se o link expirou, a equipe C Cont pode gerar um novo — é só avisar.
        </p>
      </div>
    )
  if (!q)
    return (
      <div className="mx-auto max-w-xl p-8 text-muted-foreground">Carregando questionário…</div>
    )

  const blocos = new Map<string, Pergunta[]>()
  for (const p of [...q.perguntas].sort((a, b) => (a.ordem || 0) - (b.ordem || 0))) {
    if (!blocos.has(p.bloco)) blocos.set(p.bloco, [])
    blocos.get(p.bloco)!.push(p)
  }
  const chaves = [...blocos.keys()].sort(
    (a, b) =>
      (ORDEM_BLOCO.indexOf(a) + 1 || 90) - (ORDEM_BLOCO.indexOf(b) + 1 || 90) || a.localeCompare(b),
  )
  const pct = q.total ? Math.round((q.respondidas / q.total) * 100) : 0

  if (finalizado || q.estado === 'respondido')
    return (
      <div className="mx-auto max-w-xl p-8">
        <div className="rounded-xl border bg-card p-6 text-center">
          <div className="text-3xl">✅</div>
          <h1 className="mt-2 font-display text-xl font-bold">Respostas recebidas!</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Obrigado! A equipe C Cont vai analisar com atenção e entra em contato com o resultado.
            Se faltar alguma informação, avisamos por aqui mesmo.
          </p>
        </div>
      </div>
    )

  return (
    <div className="mx-auto max-w-2xl space-y-5 p-4 sm:p-8">
      <header className="space-y-2">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <img src="/skip.png" alt="C Cont" className="h-6 w-6 rounded" /> C Cont · C Consulting
          Group
        </div>
        <h1 className="font-display text-2xl font-bold">Questionário de Planejamento Tributário</h1>
        <p className="text-sm text-muted-foreground">
          {q.empresa} · CNPJ{' '}
          {q.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')}
        </p>
        <div className="flex items-center gap-3">
          <div className="h-2 flex-1 rounded-full bg-muted">
            <div
              className="h-2 rounded-full bg-primary transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="text-xs tabular-nums text-muted-foreground">
            {q.respondidas}/{q.total}
          </span>
        </div>
        {q.prazo && (
          <p className="text-xs text-muted-foreground">
            Válido até {q.prazo.split('-').reverse().join('/')}.
          </p>
        )}
      </header>

      {chaves.map((bloco) => (
        <section key={bloco} className="space-y-3">
          <h2 className="font-display text-base font-bold">{NOME_BLOCO[bloco] || bloco}</h2>
          {blocos.get(bloco)!.map((p) => (
            <PerguntaItem
              key={p.id}
              p={p}
              atual={local[p.id]}
              aoSalvar={(valor, soube) => salvarPergunta(p, valor, soube)}
            />
          ))}
        </section>
      ))}

      <footer className="space-y-3 pt-2">
        {salvandoMsg && <p className="text-xs text-muted-foreground">{salvandoMsg}</p>}
        <button
          onClick={concluir}
          disabled={enviando}
          className="w-full rounded-lg bg-primary px-4 py-3 font-semibold text-primary-foreground shadow hover:bg-primary/90 disabled:opacity-50"
        >
          {enviando ? 'Enviando…' : 'Concluir e enviar'}
        </button>
        <p className="text-center text-xs text-muted-foreground">
          Suas respostas são salvas automaticamente — pode fechar e voltar depois pelo mesmo link.
        </p>
      </footer>
    </div>
  )
}

function PerguntaItem({
  p,
  atual,
  aoSalvar,
}: {
  p: Pergunta
  atual?: { valor: unknown; soube: boolean }
  aoSalvar: (valor: unknown, soube: boolean) => void
}) {
  const valor = atual?.valor ?? null
  const soube = atual?.soube ?? true
  const moeda = (v: unknown) => {
    if (v == null || v === '') return ''
    const n = Number(String(v).replace(/\./g, '').replace(',', '.'))
    return isNaN(n) ? String(v) : n.toLocaleString('pt-BR', { minimumFractionDigits: 2 })
  }
  const num = (v: unknown) => {
    if (v == null) return ''
    const n = Number(String(v).replace(',', '.'))
    return isNaN(n) ? String(v) : String(n)
  }
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <div className="font-medium">
        {p.requerido && <span className="text-red-600">*</span>} {p.label}
      </div>
      {p.ajuda && <div className="mt-0.5 text-xs text-muted-foreground">{p.ajuda}</div>}
      {p.prefill?.valor != null && p.prefill.valor !== '' && (
        <div className="mt-1 rounded-md bg-muted/60 px-2 py-1 text-xs text-muted-foreground">
          Já temos este dado ({p.prefill.fonte}): <strong>{String(p.prefill.valor)}</strong> —
          confirme ou corrija.
        </div>
      )}
      <div className="mt-3 space-y-2">
        {p.tipo === 'sim_nao' ? (
          <div className="flex flex-wrap gap-2">
            {[
              [true, 'Sim'],
              [false, 'Não'],
            ].map(([v, t]) => (
              <button
                key={String(v)}
                type="button"
                onClick={() => aoSalvar(v, true)}
                className={
                  'rounded-lg border px-4 py-2 text-sm transition-colors ' +
                  (valor === v
                    ? 'border-primary bg-primary text-white'
                    : 'border-input hover:bg-accent')
                }
              >
                {t}
              </button>
            ))}
          </div>
        ) : p.tipo === 'select' ? (
          <select
            className={classeSelect}
            value={String(valor ?? '')}
            onChange={(e) => aoSalvar(e.target.value || null, true)}
          >
            <option value="">— escolher —</option>
            {(p.opcoes || []).map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.label}
              </option>
            ))}
          </select>
        ) : p.tipo === 'setores' || p.tipo === 'operacoes' ? (
          <div className="flex flex-wrap gap-2">
            {(p.opcoes || []).map((o) => {
              const marcados = Array.isArray(valor) ? (valor as string[]) : []
              const on = marcados.includes(o.valor)
              return (
                <button
                  key={o.valor}
                  type="button"
                  onClick={() =>
                    aoSalvar(
                      on ? marcados.filter((x) => x !== o.valor) : [...marcados, o.valor],
                      true,
                    )
                  }
                  className={
                    'rounded-full border px-3 py-1 text-xs transition-colors ' +
                    (on
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-input hover:bg-accent')
                  }
                >
                  {o.label}
                </button>
              )
            })}
          </div>
        ) : p.tipo === 'textarea' ? (
          <textarea
            className={classeTexto}
            rows={3}
            value={String(valor ?? '')}
            onChange={(e) => aoSalvar(e.target.value, true)}
          />
        ) : (
          <input
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm"
            inputMode={p.tipo === 'moeda' || p.tipo === 'number' ? 'decimal' : undefined}
            value={
              p.tipo === 'moeda'
                ? moeda(valor)
                : p.tipo === 'number'
                  ? num(valor)
                  : String(valor ?? '')
            }
            placeholder={p.tipo === 'moeda' ? 'R$ 0,00' : p.tipo === 'data' ? 'AAAA-MM-DD' : ''}
            onChange={(e) => aoSalvar(e.target.value, true)}
          />
        )}
        <div>
          <button
            type="button"
            onClick={() => aoSalvar(null, false)}
            className={
              'rounded-md border px-3 py-1 text-xs transition-colors ' +
              (soube === false
                ? 'border-muted bg-muted text-white'
                : 'border-input hover:bg-accent')
            }
          >
            Não sei esta resposta
          </button>
        </div>
      </div>
    </div>
  )
}
