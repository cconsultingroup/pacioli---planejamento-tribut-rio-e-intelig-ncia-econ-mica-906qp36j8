// Cliente das rotas do Pacioli Strategic (/backend/v1/stg/*).
// Nada aqui toca coleções do Pacioli: o Strategic vive em stg_* e é somente ADIÇÃO.
import pb from '@/lib/pocketbase/client'

export interface Lacuna {
  campo: string
  porque: string
  pedir: string
}

export interface OportunidadeStrategic {
  nome: string
  tributo: string
  horizonte: 'passado' | 'presente' | 'futuro'
  tipo: 'credito_historico' | 'economia_recorrente' | 'oportunidade_futura'
  situacaoAtual: string
  estrategia: string
  fundamento: string
  fonte: string
  fonteUrl: string
  fonteVigencia: string
  requisitos: string
  documentos: string
  periodo: string
  memoria: string
  economia: number
  investimento: number
  custos: number
  outros: number
  ganhoLiquido: number
  riscoJuridico: string
  riscoOperacional: string
  confianca: string
  pendencias: string
  prazo: string
  chaveBase: string
  classe: 'disponivel' | 'controversa' | 'conferencia' | 'potencial'
  viabilidade?: {
    fluxo: { ano: number; economia: number; liquido: number; acumulado: number }[]
    vpl: number
    paybackAno: number | null
    tma: number
    aceita: boolean
    sensibilidade: { cenario: string; vpl: number }[]
  }
}

export interface RegimeResultado {
  rotulo: string
  regime: string
  total: number
  tributos: Record<string, number>
  cobertura: { icmsIss: boolean; folha: boolean; federal: boolean }
  memoria: { etapa: string; formula: string; valor: number | null; nota?: string }[]
  nota: string
}

export interface ReformaLinha {
  ano: number
  cbs: number
  ibs: number
  pisCofinsVivo: boolean
  icmsIssPercentual: number
  antigos: number
  novosBrutos: number
  novosCusto: number
  compensavel: boolean
  total: number
  deltaVsHoje: number
  nota: string
}

export interface ResultadoStrategic {
  ok: boolean
  geradoEm: string
  cnpj: string
  nome: string
  premissas: {
    cbsRef: number
    ibsRef: number
    crescimento: number
    tma: number
    impostoSeletivo: number
  }
  diagnostico: {
    receita: number
    cargaAtual: number | null
    cargaPercentual: number | null
    regimeAtual: string
    regimeRecomendado: string | null
    economiaRegime: number
    creditosHistoricos: number
    economiaRecorrente: number
    consumoHoje: number
    consumo2033: number
    piorAnoReforma: number
    deltaPiorAno: number
    creditoCadeia: number
  }
  regimes: RegimeResultado[]
  melhorRegime: string | null
  atualEhMelhor: boolean
  oportunidades: OportunidadeStrategic[]
  naoSomados: { nome: string; motivo: string }[]
  reforma: ReformaLinha[]
  lacunas: Lacuna[]
  avisos: { campo: string; texto: string }[]
  auditoria: string[]
}

export interface PerfilStrategic {
  regimeAtual: 'simples' | 'presumido' | 'real-anual' | 'real-trimestral'
  anexoSimples: 'I' | 'II' | 'III' | 'IV' | 'V'
  atividade: 'servicos' | 'comercio' | 'industria'
  receitaAnual: number | null
  receitaServicos: number | null
  lucroContabil: number | null
  margemLucro: number | null
  folhaAnual: number | null
  comprasCreditaveis: number | null
  insumosAnuais: number | null
  energiaAnual: number | null
  fretesAnual: number | null
  imobilizadoCompras: number | null
  prejuizoFiscal: number | null
  baseNegativaCsll: number | null
  retencoesPisCofins: number | null
  aliquotaIcms: number | null
  aliquotaIss: number | null
  encargoPatronal: number | null
}

export const perfilStrategicVazio = (): PerfilStrategic =>
  ({
    regimeAtual: 'presumido',
    anexoSimples: 'I',
    atividade: 'servicos',
    receitaAnual: null,
    receitaServicos: null,
    lucroContabil: null,
    margemLucro: null,
    folhaAnual: null,
    comprasCreditaveis: null,
    insumosAnuais: null,
    energiaAnual: null,
    fretesAnual: null,
    imobilizadoCompras: null,
    prejuizoFiscal: null,
    baseNegativaCsll: null,
    retencoesPisCofins: null,
    aliquotaIcms: null,
    aliquotaIss: null,
    encargoPatronal: null,
  }) as unknown as PerfilStrategic

export interface EstadoTrava {
  modo: 'ativo' | 'congelado'
  baselineRef?: string
  baselineVersao?: string
  baselineEm?: string
  congeladoEm?: string
  congeladoPor?: string
  motivo?: string
  aviso?: string
  snapshots?: { em: string; rotulo: string; total: number }[]
}

function token(): Record<string, string> {
  return pb.authStore.token ? { Authorization: pb.authStore.token } : {}
}

export async function chamar<T>(rota: string, init?: RequestInit): Promise<T> {
  const r = await fetch(pb.buildURL(rota), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...token(), ...(init?.headers || {}) },
  })
  const corpo = await r.json().catch(() => ({}))
  if (!r.ok) {
    const c = corpo as { erro?: string; message?: string }
    const e = new Error(c.erro || c.message || r.statusText) as Error & { status?: number }
    e.status = r.status
    throw e
  }
  return corpo as T
}

export const lerTrava = () => chamar<EstadoTrava>('/backend/v1/stg/modo')

export const mudarTrava = (modo: 'ativo' | 'congelado', motivo?: string) =>
  chamar<{ ok: boolean; modo: string; antes: string }>('/backend/v1/stg/modo', {
    method: 'POST',
    body: JSON.stringify({ modo, motivo }),
  })

export const simular = (corpo: {
  cnpj: string
  nome: string
  perfil: PerfilStrategic
  premissas: {
    cbsRef: number
    ibsRef: number
    crescimento: number
    tma: number
    impostoSeletivo: number
  }
}) =>
  chamar<ResultadoStrategic>('/backend/v1/stg/simular', {
    method: 'POST',
    body: JSON.stringify(corpo),
  })

export interface ConferenciaSnapshot {
  atual: { contagens: Record<string, number>; total: number }
  referencia: {
    em: string
    rotulo: string
    contagens: Record<string, number>
    total: number
  } | null
  baselineRef?: string
  igual: boolean | null
  divergencias: { colecao: string; antes: number; agora: number }[]
}

export const conferirSnapshot = () =>
  chamar<ConferenciaSnapshot>('/backend/v1/stg/snapshot-conferir')

export const registrarSnapshot = () =>
  chamar<{ ok: boolean; id: string; contagens: Record<string, number>; total: number }>(
    '/backend/v1/stg/snapshot-registrar',
    { method: 'POST', body: '{}' },
  )
