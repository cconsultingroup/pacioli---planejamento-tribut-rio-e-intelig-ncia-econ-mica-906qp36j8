// Painel do Pacioli Strategic — ADIÇÃO ao Pacioli. Não altera nenhuma tela existente.
// Carrega diagnóstico, oportunidades, regimes e reforma; a trava de segurança fica no topo.
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Lock, Play, Unlock } from 'lucide-react'
import { Badge } from '@/planejamento/ui/badge'
import { Button } from '@/planejamento/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/planejamento/ui/card'
import { Skeleton } from '@/planejamento/ui/skeleton'
import { brl } from '@/planejamento/components/comuns'
import {
  type EstadoTrava,
  type PerfilStrategic,
  type ResultadoStrategic,
  lerTrava,
  mudarTrava,
  perfilStrategicVazio,
  simular,
} from '@/strategic/lib/api'

const CAMPO = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm tabular-nums'
const ROTULO = 'text-xs font-medium text-muted-foreground'

function Moeda({
  rotulo,
  valor,
  aoMudar,
  ajuda,
}: {
  rotulo: string
  valor: number | null
  aoMudar: (v: number | null) => void
  ajuda?: string
}) {
  return (
    <label className="block space-y-1">
      <span className={ROTULO}>{rotulo}</span>
      <input
        className={CAMPO}
        inputMode="decimal"
        value={valor == null ? '' : String(valor).replace('.', ',')}
        placeholder="0,00"
        onChange={(e) => {
          const s = e.target.value.trim()
          if (!s) return aoMudar(null)
          // "1.234,56" e "1234.56" precisam dar o mesmo número; "8,8" não pode virar 88.
          const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : Number(s)
          if (!isNaN(n)) aoMudar(n)
        }}
      />
      {ajuda && (
        <span className="block text-[11px] leading-tight text-muted-foreground">{ajuda}</span>
      )}
    </label>
  )
}

function Selo({ texto, tom }: { texto: string; tom: 'ok' | 'aviso' | 'risco' | 'secondary' }) {
  return <Badge variant={tom}>{texto}</Badge>
}

const TOM_CLASSE: Record<string, 'ok' | 'aviso' | 'risco' | 'secondary'> = {
  disponivel: 'ok',
  potencial: 'secondary',
  conferencia: 'aviso',
  controversa: 'risco',
}

const NOME_CLASSE: Record<string, string> = {
  disponivel: 'Disponível',
  potencial: 'Potencial',
  conferencia: 'Conferência',
  controversa: 'Controvertida',
}

export default function StrategicPainel() {
  const [trava, setTrava] = useState<EstadoTrava | null>(null)
  const [perfil, setPerfil] = useState<PerfilStrategic>(perfilStrategicVazio())
  const [cnpj, setCnpj] = useState('')
  const [nome, setNome] = useState('')
  const [premissas, setPremissas] = useState({
    cbsRef: 8.8,
    ibsRef: 17.7,
    crescimento: 0,
    tma: 12,
    impostoSeletivo: 0,
  })
  const [res, setRes] = useState<ResultadoStrategic | null>(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [mudando, setMudando] = useState(false)

  const carregarTrava = useCallback(() => {
    lerTrava()
      .then(setTrava)
      .catch((e: Error) => setErro(e.message))
  }, [])

  useEffect(() => {
    carregarTrava()
  }, [carregarTrava])

  const congelado = trava?.modo === 'congelado'

  async function calcular() {
    setErro('')
    setCarregando(true)
    try {
      const r = await simular({ cnpj: cnpj.replace(/\D/g, ''), nome, perfil, premissas })
      setRes(r)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setCarregando(false)
    }
  }

  async function alternarTrava() {
    setMudando(true)
    setErro('')
    try {
      const alvo = congelado ? 'ativo' : 'congelado'
      await mudarTrava(alvo, alvo === 'congelado' ? 'Parada solicitada pelo administrador.' : '')
      carregarTrava()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setMudando(false)
    }
  }

  const alt = <K extends keyof PerfilStrategic>(k: K, v: PerfilStrategic[K]) =>
    setPerfil((p) => ({ ...p, [k]: v }))

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-bold sm:text-2xl">PACIOLI STRATEGIC</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          O que a empresa pode <b>recuperar</b>, <b>economizar</b> e <b>transformar</b>. Módulo
          acrescentado ao Pacioli: nada do que já existe foi alterado, e nenhum número daqui é
          transmitido a declaração, DARF ou PER/DCOMP.
        </p>
      </div>

      {/* ---- TRAVA DE SEGURANÇA ---- */}
      {trava == null ? (
        <Skeleton className="h-20 w-full" />
      ) : (
        <Card className={congelado ? 'border-risco/40 bg-risco/5' : 'border-ok/30 bg-ok/5'}>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {congelado ? (
                  <Lock className="size-4 text-risco" />
                ) : (
                  <Unlock className="size-4 text-ok" />
                )}
                <span className="font-semibold">
                  {congelado ? 'Strategic congelado' : 'Strategic ativo'}
                </span>
                <Selo
                  texto={`Ponto de retorno ${trava.baselineVersao || '—'} (${trava.baselineRef || '—'})`}
                  tom="secondary"
                />
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {congelado
                  ? `Nada é calculado nem gravado. ${trava.motivo || ''}`
                  : 'Congelar para o Strategic por inteiro: as rotas param e as tabelas do módulo recusam gravação no banco, não só na tela. O Pacioli continua funcionando normalmente.'}
              </p>
              {trava.aviso && (
                <p className="text-[11px] leading-tight text-muted-foreground">{trava.aviso}</p>
              )}
            </div>
            <Button
              size="sm"
              variant={congelado ? 'default' : 'outline'}
              onClick={alternarTrava}
              disabled={mudando}
            >
              {congelado ? <Play /> : <Lock />}
              {mudando ? 'Aplicando…' : congelado ? 'Descongelar' : 'Congelar Strategic'}
            </Button>
          </CardContent>
        </Card>
      )}

      {erro && (
        <div className="rounded-lg border border-risco/30 bg-risco/5 px-3 py-2 text-sm text-risco">
          {erro}
        </div>
      )}

      {/* ---- ENTRADA ---- */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle>1. Perfil para a simulação</CardTitle>
          <Button size="sm" onClick={calcular} disabled={carregando || congelado}>
            <Play /> {carregando ? 'Calculando…' : 'Calcular'}
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1">
              <span className={ROTULO}>CNPJ</span>
              <input
                className={CAMPO}
                value={cnpj}
                onChange={(e) => setCnpj(e.target.value)}
                placeholder="só números"
              />
            </label>
            <label className="block space-y-1 sm:col-span-1 lg:col-span-3">
              <span className={ROTULO}>Cliente</span>
              <input
                className={CAMPO}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="razão social"
              />
            </label>
            <label className="block space-y-1">
              <span className={ROTULO}>Regime atual</span>
              <select
                className={CAMPO}
                value={perfil.regimeAtual}
                onChange={(e) =>
                  alt('regimeAtual', e.target.value as PerfilStrategic['regimeAtual'])
                }
              >
                <option value="simples">Simples Nacional</option>
                <option value="presumido">Lucro Presumido</option>
                <option value="real-anual">Lucro Real — anual</option>
                <option value="real-trimestral">Lucro Real — trimestral</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className={ROTULO}>Atividade</span>
              <select
                className={CAMPO}
                value={perfil.atividade}
                onChange={(e) => alt('atividade', e.target.value as PerfilStrategic['atividade'])}
              >
                <option value="servicos">Serviços</option>
                <option value="comercio">Comércio</option>
                <option value="industria">Indústria</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className={ROTULO}>Anexo (se Simples)</span>
              <select
                className={CAMPO}
                value={perfil.anexoSimples}
                onChange={(e) =>
                  alt('anexoSimples', e.target.value as PerfilStrategic['anexoSimples'])
                }
              >
                {['I', 'II', 'III', 'IV', 'V'].map((a) => (
                  <option key={a} value={a}>
                    Anexo {a}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Moeda
              rotulo="Receita anual"
              valor={perfil.receitaAnual}
              aoMudar={(v) => alt('receitaAnual', v)}
            />
            <Moeda
              rotulo="Receita de serviços"
              valor={perfil.receitaServicos}
              aoMudar={(v) => alt('receitaServicos', v)}
              ajuda="parte da receita sujeita a ISS"
            />
            <Moeda
              rotulo="Lucro contábil"
              valor={perfil.lucroContabil}
              aoMudar={(v) => alt('lucroContabil', v)}
              ajuda="antes de IRPJ/CSLL"
            />
            <Moeda
              rotulo="Margem de lucro (%)"
              valor={perfil.margemLucro}
              aoMudar={(v) => alt('margemLucro', v)}
              ajuda="usada se o lucro não for informado"
            />
            <Moeda
              rotulo="Folha + pró-labore"
              valor={perfil.folhaAnual}
              aoMudar={(v) => alt('folhaAnual', v)}
            />
            <Moeda
              rotulo="Encargo patronal (%)"
              valor={perfil.encargoPatronal}
              aoMudar={(v) => alt('encargoPatronal', v)}
              ajuda="CPP + RAT×FAP + terceiros"
            />
            <Moeda
              rotulo="Compras com crédito"
              valor={perfil.comprasCreditaveis}
              aoMudar={(v) => alt('comprasCreditaveis', v)}
            />
            <Moeda
              rotulo="Insumos (limpeza, EPI, uniforme)"
              valor={perfil.insumosAnuais}
              aoMudar={(v) => alt('insumosAnuais', v)}
            />
            <Moeda
              rotulo="Energia elétrica"
              valor={perfil.energiaAnual}
              aoMudar={(v) => alt('energiaAnual', v)}
            />
            <Moeda
              rotulo="Fretes na aquisição"
              valor={perfil.fretesAnual}
              aoMudar={(v) => alt('fretesAnual', v)}
            />
            <Moeda
              rotulo="Ativo imobilizado no ano"
              valor={perfil.imobilizadoCompras}
              aoMudar={(v) => alt('imobilizadoCompras', v)}
            />
            <Moeda
              rotulo="Prejuízo fiscal acumulado"
              valor={perfil.prejuizoFiscal}
              aoMudar={(v) => alt('prejuizoFiscal', v)}
            />
            <Moeda
              rotulo="Base negativa de CSLL"
              valor={perfil.baseNegativaCsll}
              aoMudar={(v) => alt('baseNegativaCsll', v)}
            />
            <Moeda
              rotulo="Retenções PIS/COFINS/CSLL"
              valor={perfil.retencoesPisCofins}
              aoMudar={(v) => alt('retencoesPisCofins', v)}
            />
            <Moeda
              rotulo="Alíquota ICMS (%)"
              valor={perfil.aliquotaIcms}
              aoMudar={(v) => alt('aliquotaIcms', v)}
            />
            <Moeda
              rotulo="Alíquota ISS (%)"
              valor={perfil.aliquotaIss}
              aoMudar={(v) => alt('aliquotaIss', v)}
            />
          </div>

          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              Premissas da Reforma Tributária (editáveis)
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Moeda
                rotulo="CBS de referência (%)"
                valor={premissas.cbsRef}
                aoMudar={(v) => setPremissas({ ...premissas, cbsRef: v ?? 0 })}
              />
              <Moeda
                rotulo="IBS de referência (%)"
                valor={premissas.ibsRef}
                aoMudar={(v) => setPremissas({ ...premissas, ibsRef: v ?? 0 })}
              />
              <Moeda
                rotulo="Imposto Seletivo (%)"
                valor={premissas.impostoSeletivo}
                aoMudar={(v) => setPremissas({ ...premissas, impostoSeletivo: v ?? 0 })}
              />
              <Moeda
                rotulo="Crescimento da receita (% a.a.)"
                valor={premissas.crescimento}
                aoMudar={(v) => setPremissas((p) => ({ ...p, crescimento: v ?? 0 }))}
              />
              <Moeda
                rotulo="TMA para VPL (%)"
                valor={premissas.tma}
                aoMudar={(v) => setPremissas({ ...premissas, tma: v ?? 0 })}
              />
            </div>
            <p className="mt-2 text-[11px] leading-tight text-muted-foreground">
              As alíquotas de referência de CBS e IBS ainda dependem de resolução do Senado. Aqui
              são premissa declarada — nunca regra fixada.
            </p>
          </details>
        </CardContent>
      </Card>

      {res && <Resultado res={res} />}
    </div>
  )
}

function Resultado({ res }: { res: ResultadoStrategic }) {
  const d = res.diagnostico
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-card p-4">
          <div className={ROTULO}>Carga atual estimada</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums">
            {brl(d.cargaAtual)}
          </div>
          <div className="text-xs text-muted-foreground">
            {d.cargaPercentual != null ? `${d.cargaPercentual.toFixed(2)}% da receita` : '—'}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className={ROTULO}>Créditos históricos</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ok">
            {brl(d.creditosHistoricos)}
          </div>
          <div className="text-xs text-muted-foreground">recuperável nos últimos 5 anos</div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className={ROTULO}>Economia recorrente</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-ok">
            {brl(d.economiaRecorrente)}
          </div>
          <div className="text-xs text-muted-foreground">por ano, sem dupla contagem</div>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <div className={ROTULO}>Regime recomendado</div>
          <div className="mt-1 font-display text-lg font-bold">
            {res.regimes.find((r) => r.regime === res.melhorRegime)?.rotulo || '—'}
          </div>
          <div className="text-xs text-muted-foreground">
            {res.atualEhMelhor ? 'o atual segue adequado' : `economia ${brl(d.economiaRegime)}/ano`}
          </div>
        </div>
      </div>

      {res.lacunas.length > 0 && (
        <Card className="border-aviso/40 bg-aviso/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <AlertTriangle className="size-4" /> Dados que faltam ({res.lacunas.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {res.lacunas.map((l) => (
              <div key={l.campo} className="rounded-md border bg-background/60 p-2">
                <div className="font-medium">{l.pedir}</div>
                <div className="text-xs text-muted-foreground">{l.porque}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">2. Comparativo de regimes — todos os aplicáveis</CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="py-1">Regime</th>
                <th className="py-1 text-right">Carga anual</th>
                <th className="py-1 text-right">% da receita</th>
                <th className="py-1">Observação</th>
              </tr>
            </thead>
            <tbody>
              {res.regimes.map((r) => (
                <tr
                  key={r.regime}
                  className={r.regime === res.melhorRegime ? 'border-t bg-ok/5' : 'border-t'}
                >
                  <td className="py-1.5 pr-2 font-medium">
                    {r.rotulo}
                    {r.regime === res.diagnostico.regimeAtual && (
                      <span className="ml-2 text-[10px] uppercase text-muted-foreground">
                        atual
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{brl(r.total)}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums text-muted-foreground">
                    {d.receita ? ((r.total / d.receita) * 100).toFixed(2) + '%' : '—'}
                  </td>
                  <td className="py-1.5 text-xs text-muted-foreground">{r.nota || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!res.atualEhMelhor && (
            <p className="mt-2 text-xs text-muted-foreground">
              Estar no melhor regime não encerra a análise: as oportunidades abaixo continuam
              valendo dentro do regime atual.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            3. Oportunidades investigadas ({res.oportunidades.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {res.oportunidades.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Nenhuma oportunidade calculável com os dados informados. Preencha insumos, energia,
              fretes, ativo ou prejuízo para o motor investigar.
            </p>
          )}
          {res.oportunidades.map((o, i) => (
            <details key={o.chaveBase + i} className="rounded-lg border">
              <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-3 text-sm">
                <Badge variant={TOM_CLASSE[o.classe] || 'secondary'}>
                  {NOME_CLASSE[o.classe] || o.classe}
                </Badge>
                <span className="min-w-0 flex-1 font-medium">{o.nome}</span>
                <span className="tabular-nums font-semibold">{brl(o.economia)}</span>
                {o.viabilidade && (
                  <span className="text-xs text-muted-foreground">
                    VPL {brl(o.viabilidade.vpl)}
                  </span>
                )}
              </summary>
              <div className="space-y-2 border-t p-3 text-sm">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <div className={ROTULO}>Situação atual</div>
                    <p>{o.situacaoAtual || '—'}</p>
                  </div>
                  <div>
                    <div className={ROTULO}>Estratégia</div>
                    <p>{o.estrategia || '—'}</p>
                  </div>
                  <div>
                    <div className={ROTULO}>Fundamento</div>
                    <p>{o.fundamento || '—'}</p>
                  </div>
                  <div>
                    <div className={ROTULO}>Fonte</div>
                    <p>
                      {o.fonteUrl ? (
                        <a
                          className="text-primary underline"
                          href={o.fonteUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {o.fonte || o.fonteUrl}
                        </a>
                      ) : (
                        o.fonte || '—'
                      )}
                    </p>
                  </div>
                  <div>
                    <div className={ROTULO}>Requisitos</div>
                    <p>{o.requisitos || '—'}</p>
                  </div>
                  <div>
                    <div className={ROTULO}>Documentos</div>
                    <p>{o.documentos || '—'}</p>
                  </div>
                  <div>
                    <div className={ROTULO}>Memória de cálculo</div>
                    <p className="tabular-nums">{o.memoria || '—'}</p>
                  </div>
                  <div>
                    <div className={ROTULO}>Ganho líquido</div>
                    <p className="tabular-nums">
                      {brl(o.ganhoLiquido)}{' '}
                      <span className="text-xs text-muted-foreground">
                        (economia {brl(o.economia)} − custos {brl(o.custos)} − investimento{' '}
                        {brl(o.investimento)})
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Selo
                    texto={`Risco jurídico ${o.riscoJuridico}`}
                    tom={
                      o.riscoJuridico === 'alto'
                        ? 'risco'
                        : o.riscoJuridico === 'medio'
                          ? 'aviso'
                          : 'ok'
                    }
                  />
                  <Selo
                    texto={`Confiança ${o.confianca}`}
                    tom={
                      o.confianca === 'alta'
                        ? 'ok'
                        : o.confianca === 'baixa'
                          ? 'aviso'
                          : 'secondary'
                    }
                  />
                  <Selo texto={o.horizonte} tom="secondary" />
                  <Selo texto="Validação pendente" tom="aviso" />
                </div>
                {o.pendencias && (
                  <p className="rounded-md bg-aviso/10 px-2 py-1 text-xs text-aviso">
                    {o.pendencias}
                  </p>
                )}
              </div>
            </details>
          ))}
          {res.naoSomados.length > 0 && (
            <div className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
              <div className="mb-1 font-semibold text-foreground">Fora do total (de propósito)</div>
              {res.naoSomados.map((n, i) => (
                <div key={i}>
                  <b>{n.nome}</b> — {n.motivo}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">4. Reforma Tributária 2026–2033</CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="py-1">Ano</th>
                <th className="py-1 text-right">CBS</th>
                <th className="py-1 text-right">IBS</th>
                <th className="py-1 text-right">Tributos atuais</th>
                <th className="py-1 text-right">CBS/IBS</th>
                <th className="py-1 text-right">Total</th>
                <th className="py-1 text-right">vs. hoje</th>
              </tr>
            </thead>
            <tbody>
              {res.reforma.map((r) => (
                <tr key={r.ano} className="border-t">
                  <td className="py-1.5 font-medium">
                    {r.ano}
                    {r.compensavel && (
                      <span className="ml-1 text-[10px] text-muted-foreground">teste</span>
                    )}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{r.cbs.toFixed(2)}%</td>
                  <td className="py-1.5 text-right tabular-nums">{r.ibs.toFixed(2)}%</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {brl(r.antigos)}
                    {r.icmsIssPercentual < 100 && (
                      <span className="ml-1 text-[10px] text-muted-foreground">
                        ICMS/ISS {r.icmsIssPercentual}%
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{brl(r.novosCusto)}</td>
                  <td className="py-1.5 text-right tabular-nums font-semibold">{brl(r.total)}</td>
                  <td
                    className={`py-1.5 text-right tabular-nums ${r.deltaVsHoje > 0 ? 'text-risco' : 'text-ok'}`}
                  >
                    {r.deltaVsHoje > 0 ? '+' : ''}
                    {brl(r.deltaVsHoje)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2 space-y-1 text-[11px] leading-tight text-muted-foreground">
            {res.reforma
              .filter((r) => [2026, 2027, 2029, 2033].includes(r.ano))
              .map((r) => (
                <p key={r.ano}>
                  <b>{r.ano}:</b> {r.nota}
                </p>
              ))}
          </div>
        </CardContent>
      </Card>

      {res.avisos.length > 0 && (
        <div className="space-y-1">
          {res.avisos.map((a, i) => (
            <p
              key={i}
              className="rounded-md border border-aviso/30 bg-aviso/5 px-2 py-1 text-xs text-aviso"
            >
              {a.texto}
            </p>
          ))}
        </div>
      )}

      <Card className="bg-muted/40">
        <CardContent className="space-y-1 pt-5 text-xs text-muted-foreground">
          <div className="mb-1 font-semibold text-foreground">Limites deste resultado</div>
          {res.auditoria.map((a, i) => (
            <p key={i}>• {a}</p>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
