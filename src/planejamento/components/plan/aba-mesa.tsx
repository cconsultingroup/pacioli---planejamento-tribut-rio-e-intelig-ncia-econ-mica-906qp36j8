import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/planejamento/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/planejamento/ui/card'
import { Aviso, Kpi, brl, classeTexto } from '@/planejamento/components/comuns'
import { pedir } from '@/planejamento/lib/dados'

interface Fonte {
  id: string
  papel: string
  titulo: string
  url: string
  estado: 'consultada' | 'indisponivel'
  motivo?: string
}

interface Proposta {
  ref: string
  papel: string
  titulo: string
  tese: string
  baseLegal: string
  fontes: string[]
  elegibilidade: string
  risco: string
  premissas: string
  dadosFaltantes: string
  economiaFiscalAnual: number | null
  custoImplantacao: number | null
  custoAnual: number | null
  mesesAteOperar: number | null
  chaveBase: string
  impactoOperacional: string
  proximoPasso: string
}

interface Custo {
  ref: string
  tipo: string
  descricao: string
  valor: number | null
  valorAnual: number | null
  base: string
  confianca: string
}

interface Parecer {
  papel: string
  estado: string
  erro?: string
  conteudo: {
    resumo?: string
    lacunas?: string[]
    propostas?: Proposta[]
    custos?: Custo[]
  } | null
}

interface ItemPlano {
  sequencia: number
  titulo: string
  sintese: string
  justificativa: string
  dependencias: string
  risco: string
  refsFiscais: string[]
  refsCusto: string[]
  economiaFiscal36: number
  custo36: number
  liquido36: number
  mesesAtivos: number
  veredito: 'aprovada' | 'condicionada' | 'reprovada'
  motivo: string
  detalhe: Proposta[]
  custos: Custo[]
}

interface Totais {
  itens: number
  aprovados: number
  condicionados: number
  reprovados: number
  economiaAprovada36: number
  custoAprovado36: number
  liquidoAprovado36: number
  economiaCondicionada36: number
  economiaReprovada36: number
  janelaMeses: number
}

interface Plano {
  itens: ItemPlano[]
  naoRecomendado: { titulo: string; motivo: string }[]
  conflitos: { tema: string; posicoes: string; decisao: string }[]
}

interface Rodada {
  execucao: string
  nome: string
  objetivo: string
  status: string
  fontes: Fonte[]
  avisos: string[]
  resumo: string
  totais: Totais | null
  plano: Plano | null
  consultadoEm: string
  consolidadoEm: string
  pareceres: Parecer[]
}

const PAPEIS: [string, string][] = [
  ['tributario', 'Tributário'],
  ['societario', 'Societário'],
  ['negocios', 'Negócios e custos'],
]

const NOME_PAPEL: Record<string, string> = {
  tributario: 'Tributário',
  societario: 'Societário',
  negocios: 'Negócios e custos',
  consolidador: 'Consolidação',
}

const ESTADO_PAPEL: Record<string, string> = {
  pendente: 'na fila',
  executando: 'trabalhando agora',
  concluido: 'concluído',
  erro: 'falhou',
}

const nomeRisco: Record<string, string> = {
  baixo: 'Baixo',
  medio: 'Médio',
  'medio-alto': 'Médio/alto',
  alto: 'Alto',
  critico: 'Crítico',
  indeterminado: 'A definir',
}

const corVeredito: Record<string, string> = {
  aprovada: 'border-ok/40 bg-ok/10 text-ok',
  condicionada: 'border-aviso/40 bg-aviso/10 text-aviso',
  reprovada: 'border-risco/40 bg-risco/10 text-risco',
}

const tomVeredito: Record<string, 'risco' | 'aviso' | 'info'> = {
  aprovada: 'info',
  condicionada: 'aviso',
  reprovada: 'risco',
}

const nomeVeredito: Record<string, string> = {
  aprovada: 'Passa na regra do custo',
  condicionada: 'Falta número para decidir',
  reprovada: 'Custo maior que o benefício',
}

export function AbaMesa({ id }: { id: string }) {
  const [objetivo, setObjetivo] = useState('')
  const [rodando, setRodando] = useState(false)
  const [etapa, setEtapa] = useState('')
  const [erro, setErro] = useState('')
  const [rodada, setRodada] = useState<Rodada | null>(null)
  const [carregando, setCarregando] = useState(true)
  const vivo = useRef(true)
  const erroAtual = useRef('')

  useEffect(() => {
    vivo.current = true
    return () => {
      vivo.current = false
    }
  }, [])

  const recarregar = useCallback(async (): Promise<Rodada | null> => {
    try {
      const r = await pedir<{ rodada: Rodada | null }>('/backend/v1/pt/mesa/' + id + '/ultima')
      if (vivo.current) setRodada(r.rodada)
      return r.rodada
    } catch {
      return null
    }
  }, [id])

  // Reabre a última rodada sem gastar modelo.
  useEffect(() => {
    let ativo = true
    setCarregando(true)
    pedir<{ rodada: Rodada | null }>('/backend/v1/pt/mesa/' + id + '/ultima')
      .then((r) => {
        if (ativo) setRodada(r.rodada)
      })
      .catch(() => {
        /* sem rodada ainda */
      })
      .finally(() => {
        if (ativo) setCarregando(false)
      })
    return () => {
      ativo = false
    }
  }, [id])

  // A fila roda no servidor (cron): a tela só acompanha até sair de 'pendente'/'executando'.
  async function esperar(papeis: string[], limiteMs: number) {
    const fim = Date.now() + limiteMs
    let ultimoAviso = ''
    while (Date.now() < fim) {
      await new Promise((r) => setTimeout(r, 5000))
      if (!vivo.current) return 'cancelado'
      const atual = await recarregar()
      const porPapel: Record<string, string> = {}
      for (const p of atual?.pareceres || []) porPapel[p.papel] = p.estado
      const pendentes = papeis.filter((x) => {
        const st = porPapel[x]
        return st === 'pendente' || st === 'executando' || st === undefined
      })
      if (!pendentes.length) return 'pronto'
      const andamento = pendentes
        .map(
          (x) =>
            (NOME_PAPEL[x] || x).toLowerCase() +
            ' (' +
            (ESTADO_PAPEL[porPapel[x]] || 'aguardando') +
            ')',
        )
        .join(', ')
      if (andamento !== ultimoAviso) {
        ultimoAviso = andamento
        setEtapa('Aguardando o servidor: ' + andamento + '…')
      }
    }
    return 'tempo'
  }

  async function rodar() {
    if (rodando) return
    setRodando(true)
    setErro('')
    erroAtual.current = ''
    setEtapa('Abrindo a rodada e retratando o contexto da empresa…')
    try {
      const inicio = await pedir<{ execucao: string }>('/backend/v1/pt/mesa/' + id + '/iniciar', {
        method: 'POST',
        body: JSON.stringify({ objetivo }),
      })
      const exec = inicio.execucao

      setEtapa('Coletando as fontes oficiais de cada especialista…')
      await pedir('/backend/v1/pt/mesa/' + exec + '/coletar', { method: 'POST', body: '{}' })

      const papeis = PAPEIS.map((p) => p[0])
      for (const papel of papeis) {
        await pedir('/backend/v1/pt/mesa/' + exec + '/parecer', {
          method: 'POST',
          body: JSON.stringify({ papel }),
        })
      }
      setEtapa('Os três especialistas estão pesquisando…')
      const r1 = await esperar(papeis, 9 * 60 * 1000)
      if (r1 === 'tempo') {
        erroAtual.current =
          'A pesquisa ainda não terminou no servidor. Ela continua rodando: volte a esta aba em alguns minutos para ver o resultado.'
        setErro(erroAtual.current)
        return
      }

      setEtapa('Consolidando os pareceres e aplicando a regra do custo…')
      await pedir('/backend/v1/pt/mesa/' + exec + '/consolidar', { method: 'POST', body: '{}' })
      const r2 = await esperar(['consolidador'], 6 * 60 * 1000)

      const final = await recarregar()
      const pendencias = (final?.pareceres || []).filter(
        (p) => p.papel !== 'consolidador' && p.estado !== 'concluido',
      )
      if (pendencias.length) {
        erroAtual.current =
          'Sem parecer de: ' +
          pendencias.map((p) => NOME_PAPEL[p.papel] || p.papel).join(', ') +
          '. Os demais foram salvos e a consolidação usa o que existe.'
        setErro(erroAtual.current)
      }
      if (r2 === 'tempo' && !erroAtual.current) {
        erroAtual.current =
          'A consolidação ainda está rodando no servidor. Os pareceres já estão salvos: volte em alguns minutos.'
        setErro(erroAtual.current)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'A mesa não concluiu esta rodada.'
      erroAtual.current = msg
      setErro(msg)
    } finally {
      if (vivo.current) {
        setRodando(false)
        setEtapa('')
      }
      await recarregar()
    }
  }

  const plano = rodada?.plano
  const totais = rodada?.totais
  const pareceres = rodada?.pareceres || []

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Mesa de agentes</CardTitle>
          <p className="text-sm text-muted-foreground">
            Três especialistas pesquisam sozinhos — tributário, societário e negócios — e um
            consolidador junta tudo num plano único. A regra da casa é aplicada pelo sistema, não
            pelo modelo:{' '}
            <strong>
              o custo completo da mudança não pode ser maior que o desconto tributário que ela gera
              em 36 meses
            </strong>
            .
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="block space-y-1 text-sm font-medium">
            <span>
              Foco desta rodada{' '}
              <span className="font-normal text-muted-foreground">
                (opcional — em branco, a mesa diagnostica sozinha)
              </span>
            </span>
            <textarea
              className={classeTexto}
              rows={3}
              maxLength={2500}
              disabled={rodando}
              value={objetivo}
              onChange={(e) => setObjetivo(e.target.value)}
              placeholder="Ex.: a empresa vai quase dobrar o faturamento em 2027 e o sócio quer preparar a sucessão. Avaliar se vale sair do Simples e se a holding patrimonial se paga."
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={() => void rodar()} disabled={rodando}>
              {rodando ? 'Mesa trabalhando…' : 'Rodar a mesa'}
            </Button>
            {carregando && <span className="text-sm text-muted-foreground">Carregando…</span>}
            {rodada && !rodando && (
              <span className="text-sm text-muted-foreground">
                Última rodada: {new Date(rodada.consultadoEm).toLocaleString('pt-BR')} ·{' '}
                {rodada.status}
              </span>
            )}
          </div>
          {rodando && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm">
              {etapa}
              <div className="mt-1 text-xs text-muted-foreground">
                O trabalho roda no servidor. São quatro etapas em sequência, de 30 s a 2 min cada;
                pode deixar esta aba aberta.
              </div>
            </div>
          )}
          {erro && <Aviso tom="risco">{erro}</Aviso>}
        </CardContent>
      </Card>

      {pareceres.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {PAPEIS.map(([chave, nome]) => ({ chave, nome }))
            .concat([{ chave: 'consolidador', nome: 'Consolidação' }])
            .map(({ chave, nome }) => {
              const st = pareceres.find((p) => p.papel === chave)?.estado || 'nao-iniciado'
              const cor =
                st === 'concluido'
                  ? 'border-ok/40 bg-ok/10 text-ok'
                  : st === 'erro'
                    ? 'border-risco/40 bg-risco/10 text-risco'
                    : st === 'executando'
                      ? 'border-primary/40 bg-primary/10 text-primary'
                      : 'border-border bg-muted/40 text-muted-foreground'
              const rotulo = st === 'nao-iniciado' ? 'não iniciado' : ESTADO_PAPEL[st] || st
              return (
                <span
                  key={chave}
                  className={'rounded-full border px-3 py-1 text-xs font-medium ' + cor}
                >
                  {nome}: {rotulo}
                </span>
              )
            })}
        </div>
      )}

      {totais && plano && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi
            titulo={'Benefício aprovado em ' + totais.janelaMeses + ' meses'}
            valor={brl(totais.economiaAprovada36)}
            detalhe={totais.aprovados + ' item(ns) passam na regra'}
            destaque
          />
          <Kpi
            titulo="Custo desses itens"
            valor={brl(totais.custoAprovado36)}
            detalhe="Implantação + recorrente no mesmo período"
          />
          <Kpi
            titulo="Líquido"
            valor={brl(totais.liquidoAprovado36)}
            detalhe="Benefício fiscal menos custo completo"
            destaque={totais.liquidoAprovado36 > 0}
          />
          <Kpi
            titulo="Fora da conta"
            valor={brl(totais.economiaCondicionada36 + totais.economiaReprovada36)}
            detalhe={
              totais.condicionados + ' a decidir · ' + totais.reprovados + ' reprovado(s) por custo'
            }
          />
        </div>
      )}

      {rodada?.resumo && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Diagnóstico consolidado</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="whitespace-pre-line">{rodada.resumo}</p>
            {rodada.avisos.length > 0 && (
              <ul className="space-y-1 text-xs text-muted-foreground">
                {rodada.avisos.map((a) => (
                  <li key={a}>· {a}</li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {plano?.itens.map((item) => (
        <Card key={item.sequencia + '-' + item.titulo}>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">
                {item.sequencia}. {item.titulo}
              </CardTitle>
              <span
                className={
                  'rounded-full border px-2.5 py-0.5 text-xs font-medium ' +
                  (corVeredito[item.veredito] || '')
                }
              >
                {nomeVeredito[item.veredito] || item.veredito}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Risco {nomeRisco[item.risco] || item.risco} · {item.mesesAtivos} meses ativos de 36
            </p>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p className="whitespace-pre-line">{item.sintese}</p>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[380px] border-collapse text-sm tabular-nums">
                <tbody>
                  <tr className="border-b">
                    <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                      Benefício fiscal em 36 meses
                    </th>
                    <td className="py-1.5 text-right">{brl(item.economiaFiscal36)}</td>
                  </tr>
                  <tr className="border-b">
                    <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                      Custo completo da mudança
                    </th>
                    <td className="py-1.5 text-right">{brl(item.custo36)}</td>
                  </tr>
                  <tr>
                    <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                      Resultado líquido
                    </th>
                    <td
                      className={
                        'py-1.5 text-right font-semibold ' +
                        (item.liquido36 > 0 ? 'text-ok' : 'text-risco')
                      }
                    >
                      {brl(item.liquido36)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <Aviso tom={tomVeredito[item.veredito] || 'aviso'}>{item.motivo}</Aviso>

            {item.justificativa && (
              <p>
                <strong>Por que entra no plano</strong>
                <br />
                {item.justificativa}
              </p>
            )}
            {item.dependencias && (
              <p>
                <strong>Do que depende</strong>
                <br />
                {item.dependencias}
              </p>
            )}

            {item.detalhe.length > 0 && (
              <div className="space-y-2">
                <h4 className="font-semibold">Propostas que sustentam este item</h4>
                {item.detalhe.map((p) => (
                  <div key={p.ref} className="rounded-lg border p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{p.ref}</span>
                      <span className="text-muted-foreground">{p.titulo}</span>
                      <span className="text-xs text-muted-foreground">
                        · {NOME_PAPEL[p.papel] || p.papel} · elegibilidade {p.elegibilidade}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-line">{p.tese}</p>
                    {p.baseLegal && (
                      <p className="mt-1 text-xs text-muted-foreground">Base: {p.baseLegal}</p>
                    )}
                    <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                      Economia {brl(p.economiaFiscalAnual)}/ano · Implantação{' '}
                      {brl(p.custoImplantacao)} · Recorrente {brl(p.custoAnual)}/ano · Começa em{' '}
                      {p.mesesAteOperar === null ? '—' : p.mesesAteOperar + ' mês(es)'}
                    </p>
                    {p.premissas && (
                      <p className="mt-1 text-xs text-muted-foreground">Premissas: {p.premissas}</p>
                    )}
                    {p.dadosFaltantes && (
                      <p className="mt-1 text-xs text-aviso">Falta: {p.dadosFaltantes}</p>
                    )}
                    {p.impactoOperacional && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Operação: {p.impactoOperacional}
                      </p>
                    )}
                    {p.proximoPasso && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Próximo passo: {p.proximoPasso}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {item.custos.length > 0 && (
              <div className="space-y-1">
                <h4 className="font-semibold">Custos considerados</h4>
                <ul className="space-y-1 text-xs">
                  {item.custos.map((c) => (
                    <li key={c.ref} className="flex flex-wrap justify-between gap-2 border-b py-1">
                      <span className="min-w-0 flex-1">
                        <strong>{c.ref}</strong> {c.descricao}
                        {c.base ? ' — ' + c.base : ''}
                      </span>
                      <span className="tabular-nums">
                        {c.valor === null ? '' : brl(c.valor) + ' único'}
                        {c.valor !== null && c.valorAnual !== null ? ' + ' : ''}
                        {c.valorAnual === null ? '' : brl(c.valorAnual) + '/ano'}
                        {c.valor === null && c.valorAnual === null ? 'sem número' : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      ))}

      {plano && plano.naoRecomendado.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ficou de fora</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {plano.naoRecomendado.map((n) => (
              <div key={n.titulo} className="rounded-lg border border-risco/20 bg-risco/5 p-3">
                <p className="font-medium">{n.titulo}</p>
                <p className="text-muted-foreground">{n.motivo}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {plano && plano.conflitos.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Divergências entre os especialistas</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {plano.conflitos.map((c) => (
              <div key={c.tema} className="rounded-lg border p-3">
                <p className="font-medium">{c.tema}</p>
                <p className="text-muted-foreground">{c.posicoes}</p>
                <p>
                  <strong>Prevaleceu:</strong> {c.decisao}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {pareceres.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pareceres independentes</CardTitle>
            <p className="text-sm text-muted-foreground">
              O que cada especialista concluiu sozinho, antes da consolidação.
            </p>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {pareceres
              .filter((p) => p.papel !== 'consolidador')
              .map((p) => (
                <details key={p.papel} className="rounded-lg border p-3">
                  <summary className="cursor-pointer font-medium">
                    {NOME_PAPEL[p.papel] || p.papel}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {p.estado === 'concluido'
                        ? (p.conteudo?.propostas?.length || 0) + ' proposta(s)'
                        : ESTADO_PAPEL[p.estado] || 'sem parecer'}
                    </span>
                  </summary>
                  <div className="mt-3 space-y-2">
                    {p.erro && <Aviso tom="risco">{p.erro}</Aviso>}
                    {p.conteudo?.resumo && (
                      <p className="whitespace-pre-line">{p.conteudo.resumo}</p>
                    )}
                    {p.conteudo?.lacunas && p.conteudo.lacunas.length > 0 && (
                      <div>
                        <strong>Dados que faltam</strong>
                        <ul className="list-disc pl-5 text-muted-foreground">
                          {p.conteudo.lacunas.map((l) => (
                            <li key={l}>{l}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {(p.conteudo?.propostas || []).map((x) => (
                      <div key={x.ref} className="rounded border bg-muted/30 p-2 text-xs">
                        <p className="font-medium">
                          {x.ref} · {x.titulo}
                        </p>
                        <p className="whitespace-pre-line">{x.tese}</p>
                        <p className="mt-1 tabular-nums text-muted-foreground">
                          {brl(x.economiaFiscalAnual)}/ano · custo {brl(x.custoImplantacao)} +{' '}
                          {brl(x.custoAnual)}/ano · risco {nomeRisco[x.risco] || x.risco}
                        </p>
                      </div>
                    ))}
                  </div>
                </details>
              ))}
          </CardContent>
        </Card>
      )}

      {rodada && rodada.fontes.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Fontes consultadas</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {rodada.fontes.map((f) => (
              <div key={f.id} className="flex flex-wrap items-baseline gap-2">
                <a href={f.url} target="_blank" rel="noreferrer" className="text-primary underline">
                  {f.id} · {f.titulo}
                </a>
                <span className="text-xs text-muted-foreground">
                  {f.estado === 'consultada' ? 'consultada' : 'não respondeu'}
                  {f.motivo ? ' (' + f.motivo + ')' : ''} · {f.papel}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {!carregando && !rodada && (
        <Aviso tom="info">
          Nenhuma rodada da mesa para este planejamento ainda. Clique em “Rodar a mesa” para abrir a
          primeira.
        </Aviso>
      )}
    </div>
  )
}
