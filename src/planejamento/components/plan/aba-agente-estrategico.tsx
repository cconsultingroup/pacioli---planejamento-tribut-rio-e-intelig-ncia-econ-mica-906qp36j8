import { useState } from 'react'
import { Button } from '@/planejamento/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/planejamento/ui/card'
import { Aviso, brl, classeSelect, classeTexto } from '@/planejamento/components/comuns'
import { pedir } from '@/planejamento/lib/dados'

interface Fonte {
  id: string
  titulo: string
  url: string
  estado: 'consultada' | 'busca' | 'indisponivel'
}

interface Cenario {
  tipo: 'pessimista' | 'base' | 'otimista'
  economiaAnual: number | null
  ganhoOperacionalAnual: number | null
  implantacao: number | null
  manutencaoAnual: number | null
  mesesAtivos: number | null
  fiscal: number | null
  custos: number | null
  liquido: number | null
  payback: number | null
}

interface Alternativa {
  titulo: string
  mudanca: string
  baseLegal: string
  fontes: string[]
  finalidade: string
  risco: string
  elegibilidade: string
  decisao: string
  premissas: string
  proximosPassos: string
  cenarios: Cenario[]
}

interface Analise {
  resumo: string
  pendencias: string[]
  alternativas: Alternativa[]
  fontes: Fonte[]
  avisos: string[]
  consultadoEm: string
}

const estadoFonte = {
  consultada: 'Página consultada',
  busca: 'Resultado de busca a confirmar',
  indisponivel: 'Página indisponível',
}
const nomeCenario = { pessimista: 'Pessimista', base: 'Base', otimista: 'Otimista' }
const ufs =
  'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
const moeda = (valor: number | null) => (valor === null ? '—' : brl(valor))

function Comparativo({ cenarios }: { cenarios: Cenario[] }) {
  const linhas = [
    ['Economia fiscal anual', (c: Cenario) => moeda(c.economiaAnual)],
    ['Ganho operacional anual', (c: Cenario) => moeda(c.ganhoOperacionalAnual)],
    ['Custo de implantação', (c: Cenario) => moeda(c.implantacao)],
    ['Custo recorrente anual', (c: Cenario) => moeda(c.manutencaoAnual)],
    ['Meses ativos', (c: Cenario) => c.mesesAtivos ?? '—'],
    ['Economia fiscal em 36 meses', (c: Cenario) => moeda(c.fiscal)],
    ['Custo total em 36 meses', (c: Cenario) => moeda(c.custos)],
    ['Ganho líquido em 36 meses', (c: Cenario) => moeda(c.liquido)],
    [
      'Retorno estimado',
      (c: Cenario) =>
        c.payback === null ? '—' : c.payback > 36 ? 'Após 36 meses' : c.payback + ' meses',
    ],
  ] as const

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[450px] border-collapse text-sm tabular-nums">
        <thead>
          <tr className="border-b text-muted-foreground">
            <th scope="col" className="py-2 pr-3 text-left">
              Indicador
            </th>
            {cenarios.map((c) => (
              <th scope="col" className="py-2 pl-3 text-right" key={c.tipo}>
                {nomeCenario[c.tipo]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map(([rotulo, mostrar]) => (
            <tr className="border-b last:border-0" key={rotulo}>
              <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                {rotulo}
              </th>
              {cenarios.map((c) => (
                <td className="whitespace-nowrap py-1.5 pl-3 text-right" key={c.tipo}>
                  {mostrar(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function AbaAgenteEstrategico({ id, ufAtual }: { id: string; ufAtual: string }) {
  const [foco, setFoco] = useState('incentivos')
  const [escopo, setEscopo] = useState('brasil')
  const [uf, setUf] = useState('')
  const [objetivo, setObjetivo] = useState('')
  const [pendente, setPendente] = useState(false)
  const [erro, setErro] = useState('')
  const [resultado, setResultado] = useState<Analise | null>(null)

  async function analisar() {
    if (pendente) return
    setPendente(true)
    setErro('')
    setResultado(null)
    try {
      setResultado(
        await pedir<Analise>('/backend/v1/pt/agente-estrategico/' + id, {
          method: 'POST',
          body: JSON.stringify({ foco, escopo, uf, objetivo }),
        }),
      )
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível analisar este planejamento.')
    } finally {
      setPendente(false)
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Agente de planejamento estratégico</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              void analisar()
            }}
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-sm font-medium">
                <span>Foco da pesquisa</span>
                <select
                  className={classeSelect}
                  value={foco}
                  disabled={pendente}
                  onChange={(e) => setFoco(e.target.value)}
                >
                  <option value="incentivos">Benefícios e incentivos</option>
                  <option value="societario">Reorganização e holdings</option>
                  <option value="operacao">Operação e CNAE</option>
                  <option value="regimes">Regimes tributários</option>
                </select>
              </label>
              <label className="space-y-1 text-sm font-medium">
                <span>Território</span>
                <select
                  className={classeSelect}
                  value={escopo}
                  disabled={pendente}
                  onChange={(e) => setEscopo(e.target.value)}
                >
                  <option value="brasil">Brasil</option>
                  <option value="uruguai">Brasil e Uruguai</option>
                  <option value="haiti">Brasil e Haiti</option>
                  <option value="todos">Brasil, Uruguai e Haiti</option>
                </select>
              </label>
              <label className="space-y-1 text-sm font-medium">
                <span>UF prioritária</span>
                <select
                  className={classeSelect}
                  value={uf}
                  disabled={pendente}
                  onChange={(e) => setUf(e.target.value)}
                >
                  <option value="">
                    {ufAtual ? 'UF atual · ' + ufAtual : 'Sem UF prioritária'}
                  </option>
                  {ufs.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-sm font-medium">
              <span>
                Objetivo e informações adicionais{' '}
                <span className="font-normal text-muted-foreground">(opcional)</span>
              </span>
              <textarea
                className={classeTexto}
                rows={3}
                maxLength={2500}
                disabled={pendente}
                value={objetivo}
                onChange={(e) => setObjetivo(e.target.value)}
                placeholder="Ex.: comparar abrir uma filial em outra UF com manter a operação atual. Informe custos conhecidos e restrições operacionais."
              />
            </label>
            <Button type="submit" disabled={pendente}>
              {pendente ? 'Consultando fontes e analisando…' : 'Pesquisar e comparar alternativas'}
            </Button>
          </form>
        </CardContent>
      </Card>
      <div aria-live="polite">
        {pendente && (
          <p className="text-sm text-muted-foreground">
            A consulta a fontes oficiais e o cálculo dos cenários podem levar alguns instantes.
          </p>
        )}
        {erro && <Aviso tom="risco">{erro}</Aviso>}
      </div>
      {resultado && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Diagnóstico</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="whitespace-pre-line">{resultado.resumo}</p>
              {resultado.alternativas.length === 0 && (
                <p>Nenhuma alternativa foi quantificada nesta análise.</p>
              )}
              {resultado.pendencias.length > 0 && (
                <div>
                  <h3 className="font-semibold">Dados a confirmar</h3>
                  <ul className="list-disc space-y-1 pl-5">
                    {resultado.pendencias.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-muted-foreground">
                Valores em reais nominais. O retorno usa o fluxo médio mensal e considera os meses
                até a entrada em operação. O travessão indica dado insuficiente.
              </p>
            </CardContent>
          </Card>
          {resultado.alternativas.map((a, i) => (
            <Card key={i}>
              <CardHeader>
                <CardTitle className="text-base">{a.titulo}</CardTitle>
                <p className="text-sm text-muted-foreground">
                  {a.finalidade} · {a.decisao} · Risco{' '}
                  {a.risco === 'medio' ? 'médio' : a.risco === 'critico' ? 'crítico' : a.risco}
                </p>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="whitespace-pre-line">{a.mudanca}</p>
                <Comparativo cenarios={a.cenarios} />
                <p>
                  <strong>Base legal e elegibilidade</strong> · {a.elegibilidade}
                  <br />
                  {a.baseLegal}
                </p>
                {a.fontes.length > 0 && (
                  <ul aria-label="Fontes da alternativa" className="flex flex-wrap gap-3">
                    {resultado.fontes
                      .filter((f) => a.fontes.includes(f.id))
                      .map((f) => (
                        <li key={f.id}>
                          <a
                            href={f.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary underline"
                          >
                            {f.id} · {f.titulo}
                          </a>
                        </li>
                      ))}
                  </ul>
                )}
                <p>
                  <strong>Premissas</strong>
                  <br />
                  {a.premissas}
                </p>
                <p>
                  <strong>Próximos passos</strong>
                  <br />
                  {a.proximosPassos}
                </p>
              </CardContent>
            </Card>
          ))}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Fontes pesquisadas</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>
                Consulta iniciada em {new Date(resultado.consultadoEm).toLocaleString('pt-BR')}.
              </p>
              <ul className="space-y-2">
                {resultado.fontes.map((f) => (
                  <li key={f.id}>
                    <a
                      href={f.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary underline"
                    >
                      {f.id} · {f.titulo}
                    </a>
                    <span className="block text-muted-foreground">{estadoFonte[f.estado]}</span>
                  </li>
                ))}
              </ul>
              {resultado.avisos.map((aviso) => (
                <Aviso key={aviso} tom="info">
                  {aviso}
                </Aviso>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
