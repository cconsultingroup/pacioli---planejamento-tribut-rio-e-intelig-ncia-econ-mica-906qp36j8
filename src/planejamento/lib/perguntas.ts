// Tipos e helpers do questionário do cliente (aba 0 e página pública /q/{token}).
// As perguntas são GERADAS pelo hook pt_questionarios.js (backend), com prefill;
// aqui ficam apenas os tipos compartidos, os nomes dos blocos e utilidades de progresso.

export interface OpcaoPergunta {
  valor: string
  label: string
}

export interface Prefill {
  valor: unknown
  fonte: string
  data: string
}

export interface Pergunta {
  id: string
  campo: string | null
  bloco: string
  ordem: number
  label: string
  tipo:
    | 'text'
    | 'textarea'
    | 'number'
    | 'data'
    | 'moeda'
    | 'sim_nao'
    | 'select'
    | 'setores'
    | 'operacoes'
  opcoes: OpcaoPergunta[] | null
  unidade: string | null
  ajuda: string
  requerido: boolean
  prefill: Prefill | null
  resposta: unknown
  respondidoEm: string | null
  respondidoPor: string | null
}

export interface RespostaCliente {
  valor: unknown
  soube: boolean
  origem: 'cliente' | 'equipe'
  respondidoEm: string
  respondidoPor: string | null
}

export interface QuestionarioResumo {
  id: string
  cnpj: string
  planejamento: string
  estado: string
  token: string
  prazo: string
  enviado_em: string
  respondido_em: string
  canal_email: boolean
  canal_whatsapp: boolean
  email_destino: string
  telefone_destino: string
  total: number
  respondidas: number
  updated: string
}

export interface QuestionarioDetalhe {
  id: string
  cnpj: string
  planejamento: string
  token: string
  estado: string
  canal_email: boolean
  canal_whatsapp: boolean
  email_destino: string
  telefone_destino: string
  prazo: string
  enviado_em: string
  respondido_em: string
  perguntas: Pergunta[]
  respostas: Record<string, RespostaCliente>
  origem_dados: Record<string, Prefill>
  total: number
  respondidas: number
}

export const NOME_BLOCO: Record<string, string> = {
  triagem: 'Triagem — o essencial',
  regime: 'Regime de tributação',
  setor: 'Setores',
  operacoes: 'Operações',
  societario: 'Societário e patrimônio',
  transicao: 'Transição 2026→2033',
}

export const ORDEM_BLOCO = ['triagem', 'regime', 'setor', 'operacoes', 'societario', 'transicao']

export const NOME_ESTADO: Record<string, string> = {
  rascunho: 'Rascunho',
  enviado: 'Enviado',
  respondido_parcial: 'Respondido em parte',
  respondido: 'Respondido',
  cancelado: 'Cancelado',
  expirado: 'Expirado',
}

export const COR_ESTADO: Record<string, string> = {
  rascunho: 'secondary',
  enviado: 'info',
  respondido_parcial: 'aviso',
  respondido: 'ok',
  cancelado: 'risco',
  expirado: 'risco',
}

/** Agrupa as perguntas por bloco, na ordem definida (blocos desconhecidos vão ao final, alfabéticos). */
export function agruparPorBloco(perguntas: Pergunta[]): [string, Pergunta[]][] {
  const por = new Map<string, Pergunta[]>()
  for (const p of [...perguntas].sort((a, b) => (a.ordem || 0) - (b.ordem || 0))) {
    if (!por.has(p.bloco)) por.set(p.bloco, [])
    por.get(p.bloco)!.push(p)
  }
  const chaves = [...por.keys()].sort(
    (a, b) =>
      (ORDEM_BLOCO.indexOf(a) + 1 || ORDEM_BLOCO.length + 1) -
        (ORDEM_BLOCO.indexOf(b) + 1 || ORDEM_BLOCO.length + 1) || a.localeCompare(b),
  )
  return chaves.map((k) => [k, por.get(k)!])
}

/** Progresso: respondidas / total (uma resposta "não sei" conta como respondida). */
export function progresso(perguntas: Pergunta[], respostas: Record<string, RespostaCliente>) {
  const total = perguntas.length
  const respondidas = perguntas.filter((p) => !!respostas[p.id]).length
  const pct = total ? Math.round((respondidas / total) * 100) : 0
  return { total, respondidas, pct }
}

/** Converte valor de resposta para exibição em texto. */
export function valorTexto(p: Pergunta, r: RespostaCliente | undefined): string {
  if (!r) return '—'
  if (r.soube === false) return 'Não sabe'
  const v = r.valor
  if (v == null || v === '') return '—'
  if (p.tipo === 'sim_nao') return v === true || v === 'sim' ? 'Sim' : 'Não'
  if (p.tipo === 'setores' || p.tipo === 'operacoes') {
    const arr = Array.isArray(v) ? v : []
    const map = new Map((p.opcoes || []).map((o) => [o.valor, o.label]))
    return arr.map((x) => map.get(String(x)) || String(x)).join(', ') || '—'
  }
  if (p.tipo === 'moeda')
    return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  if (p.tipo === 'data') return String(v).slice(0, 10).split('-').reverse().join('/')
  if (p.tipo === 'select') {
    const map = new Map((p.opcoes || []).map((o) => [o.valor, o.label]))
    return map.get(String(v)) || String(v)
  }
  return String(v)
}
