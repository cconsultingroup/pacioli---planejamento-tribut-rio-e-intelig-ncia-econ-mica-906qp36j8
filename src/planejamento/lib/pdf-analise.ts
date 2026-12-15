// Gerador do PDF da análise completa do planejamento (client-side) + envio.
// PDF escrito à mão em TypeScript, byte a byte (mesma técnica do svg.ts), sem
// biblioteca: páginas A4, Helvetica, seções e tabelas. Envia base64 para a rota
// /backend/v1/pt/enviar-pdf/{id} (SMTP do PocketBase, remetente = conta logada).
import { dadosRelatorio, respostasObrigatorias } from './respostas'
import { NOME_REGIME, compararRegimes, regimeIdDoPerfil, type Comparativo } from './comparativo'
import { fmtMoeda } from './calculo'
import { NOME_SITUACAO, NOME_TRIBUTO, type Estrategia, type Planejamento } from './tipos'
import { cnpjFmt } from './utils'
import { pedir } from './dados'

// ----------------------------------------------------------------- primitivas PDF

type Linha =
  | { t: 't'; x: string; n?: string }
  | { t: 'h'; x: string }
  | { t: 'kv'; k: string; v: string }
  | { t: 'sep' }
  | { t: 'esp' }
  | { t: 'tab'; c: string[][]; w: number[] }
  | { t: 'pag' }

const A4_W = 595.28
const A4_H = 841.89
const MARGEM = 48
const MAXX = A4_W - MARGEM

function escapar(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

// Largura aproximada do texto em Helvetica (para quebrar linha e caber na página).
function largura(s: string, negrito: boolean): number {
  let w = 0
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    if (c < 32) continue
    if (c >= 32 && c <= 126) {
      const t =
        '|||||||||||||||||||`|||,,,,,,,,,,,,,,,,|||.||||||||||0111122334445556667778899000112234567891234000000000000000000000000000000'
      const i = c - 32
      w += t.charCodeAt(i >= t.length ? t.length - 1 : i) || 556
    } else w += 556
  }
  return (w / 1000) * (negrito ? 11 : 10)
}

function quebrar(s: string, max: number, negrito: boolean): string[] {
  const palavras = s.split(/\s+/)
  const linhas: string[] = []
  let l = ''
  for (const p of palavras) {
    const teste = l ? l + ' ' + p : p
    if (largura(teste, negrito) <= max) l = teste
    else {
      if (l) linhas.push(l)
      if (largura(p, negrito) > max) {
        // palavra maior que a linha: corta dura
        let pedaco = ''
        for (const ch of p) {
          if (largura(pedaco + ch, negrito) > max) {
            linhas.push(pedaco)
            pedaco = ch
          } else pedaco += ch
        }
        l = pedaco
      } else l = p
    }
  }
  if (l) linhas.push(l)
  return linhas.length ? linhas : ['']
}

const CORES = {
  tinta: '20 28 26',
  apagado: '90 102 98',
  primario: '11 79 74',
  linha: '200 208 205',
  fundo: '240 244 242',
}

// ----------------------------------------------------------------- montagem da análise

export interface DadosPdf {
  nomeArquivo: string
  linhas: Linha[]
}

export function montarAnalise(pl: Planejamento, mapa: Map<number, Estrategia>): DadosPdf {
  const d = dadosRelatorio(pl, mapa)
  const linhas: Linha[] = []

  // Cabeçalho do documento
  linhas.push({
    t: 't',
    x: 'PACIOLI · PLANEJAMENTO TRIBUTÁRIO E INTELIGÊNCIA ECONÔMICA',
    n: 'capa',
  })
  linhas.push({ t: 'h', x: `Análise completa — ${pl.nome}` })
  linhas.push({ t: 'sep' })
  linhas.push({ t: 'kv', k: 'Empresa (CNPJ)', v: cnpjFmt(pl.cnpj) || '—' })
  linhas.push({ t: 'kv', k: 'Período analisado', v: pl.periodo || '—' })
  linhas.push({ t: 'kv', k: 'Data da análise', v: new Date().toLocaleDateString('pt-BR') })
  linhas.push({ t: 'kv', k: 'Status', v: pl.status || '—' })
  linhas.push({ t: 'esp' })

  // 1. Situação atual
  linhas.push({ t: 'h', x: '1. Situação atual tributária' })
  const vals = (Object.entries(pl.atual.valores) as [string, number][]).filter(([, v]) => v)
  linhas.push({
    t: 'kv',
    k: 'Regime atual',
    v: NOME_REGIME[regimeIdDoPerfil(pl.perfil)] || pl.perfil.regime || '—',
  })
  linhas.push({
    t: 'kv',
    k: `Tributos no exercício ${pl.atual.anoReferencia}`,
    v: vals.length
      ? vals
          .map(([t, v]) => `${NOME_TRIBUTO[t as keyof typeof NOME_TRIBUTO] || t}: ${fmtMoeda(v)}`)
          .join('; ')
      : 'Não informado',
  })
  linhas.push({ t: 'kv', k: 'Carga tributária total', v: `${fmtMoeda(d.totalAtual)} / ano` })
  linhas.push({ t: 'esp' })

  // 2. Comparativo de regimes
  linhas.push({ t: 'h', x: '2. Comparativo de regimes (mesma base, cenários 2026–2033)' })
  let comp: Comparativo | null = null
  try {
    comp = compararRegimes(pl.perfil, pl.atual)
  } catch {
    comp = null
  }
  if (comp && comp.regimes.length) {
    linhas.push({
      t: 'tab',
      c: [
        ['Regime', 'Total anual', 'Diferença vs. atual'],
        ...comp.regimes.map((r) => [
          r.nome,
          fmtMoeda(r.total),
          fmtMoeda(r.total - (comp!.atual?.total ?? 0)),
        ]),
      ],
      w: [0.42, 0.29, 0.29],
    })
  } else {
    linhas.push({ t: 't', x: 'Comparativo indisponível com os dados atuais do perfil.' })
  }
  linhas.push({ t: 'esp' })

  // 3. Estratégias (triagem + economia)
  linhas.push({ t: 'h', x: '3. Triagem e economia por estratégia' })
  if (d.triagem.length) {
    linhas.push({
      t: 'tab',
      c: [
        ['Código', 'Estratégia', 'Situação', 'Economia/ano'],
        ...d.triagem.map((x) => [
          x.e.codigo,
          x.e.titulo,
          NOME_SITUACAO[x.final] || x.final,
          x.a ? fmtMoeda(x.av?.economiaTributaria ?? 0) : '—',
        ]),
      ],
      w: [0.12, 0.42, 0.2, 0.26],
    })
  } else {
    linhas.push({ t: 't', x: 'Nenhuma estratégia avaliada até o momento.' })
  }
  linhas.push({ t: 'esp' })

  // 4. Economia consolidada e projeção
  linhas.push({ t: 'h', x: '4. Economia consolidada e projeção 2026–2033' })
  linhas.push({
    t: 'kv',
    k: 'Economia tributária anual (sem dupla contagem)',
    v: fmtMoeda(d.cons.economiaTributaria),
  })
  linhas.push({
    t: 'kv',
    k: 'Custos anuais / implantação',
    v: `${fmtMoeda(d.cons.custosAnuais)} / ${fmtMoeda(d.cons.custoImplantacao)}`,
  })
  linhas.push({ t: 'kv', k: 'Benefício líquido no 1º ano', v: fmtMoeda(d.cons.beneficioLiquido) })
  for (const av of d.cons.avisos) linhas.push({ t: 't', x: '• ' + av })
  linhas.push({ t: 'esp' })
  linhas.push({
    t: 'tab',
    c: [
      ['Ano', 'Economia', 'Custos', 'Líquido'],
      ...d.proj.anos.map((a) => [
        String(a.ano),
        fmtMoeda(a.economia),
        fmtMoeda(a.custos),
        fmtMoeda(a.economia - a.custos),
      ]),
    ],
    w: [0.16, 0.28, 0.28, 0.28],
  })
  linhas.push({ t: 'esp' })

  // 5. Plano de implementação
  linhas.push({ t: 'h', x: '5. Plano de implementação' })
  if (pl.tarefas.length) {
    linhas.push({
      t: 'tab',
      c: [
        ['Tarefa', 'Área', 'Responsável', 'Prazo', 'Status'],
        ...pl.tarefas.map((t) => [
          t.descricao,
          t.area || '—',
          t.responsavel || '—',
          t.prazo ? t.prazo.split('-').reverse().join('/') : '—',
          t.status,
        ]),
      ],
      w: [0.34, 0.16, 0.2, 0.14, 0.16],
    })
  } else {
    linhas.push({ t: 't', x: 'Plano ainda sem tarefas cadastradas.' })
  }
  linhas.push({ t: 'esp' })

  // 6. Respostas obrigatórias
  linhas.push({ t: 'h', x: '6. Respostas obrigatórias do planejamento' })
  for (const r of respostasObrigatorias(pl, mapa)) {
    linhas.push({ t: 'kv', k: r.pergunta, v: r.resposta })
    linhas.push({ t: 'esp' })
  }

  linhas.push({ t: 'sep' })
  linhas.push({
    t: 't',
    x: 'Documento confidencial gerado automaticamente pelo Pacioli. Valores potenciais não são economia realizada nem promessa de resultado. Base: dados do perfil deste planejamento na data da análise.',
  })

  const nomeArquivo = `Analise - ${pl.nome || pl.cnpj || 'planejamento'}.pdf`
    .replace(/[/\\:*?"<>|]/g, '')
    .slice(0, 80)
  return { nomeArquivo, linhas }
}

// ----------------------------------------------------------------- serialização PDF

const rodape = 'Pacioli — Planejamento Tributário e Inteligência Econômica · documento confidencial'

function esc(s: string) {
  return escapar(s)
}

/** Escreve o PDF (Uint8Array) a partir das linhas montadas. */
export function montarPdf(dados: DadosPdf): Uint8Array {
  const corpo: string[] = []
  const paginas: string[] = []
  let y = A4_H - MARGEM
  let nPag = 1

  const novaPagina = () => {
    // rodapé
    corpo.push(`BT /F2 7.5 Tf ${CORES.apagado} rg 1 0 0 1 ${MARGEM} 30 Tm (${esc(rodape)}) Tj ET`)
    paginas.push(corpo.join('\n'))
    corpo.length = 0
    y = A4_H - MARGEM
    nPag++
  }
  const precisa = (h: number) => {
    if (y - h < 52) novaPagina()
  }

  const texto = (s: string, x: number, yy: number, tam: number, negrito: boolean, cor: string) => {
    corpo.push(
      `BT /F${negrito ? 2 : 1} ${tam} Tf ${cor} rg 1 0 0 1 ${x.toFixed(2)} ${yy.toFixed(2)} Tm (${esc(s)}) Tj ET`,
    )
  }

  const larguras = (w: number[]) => w.map((x) => x * (MAXX - MARGEM))

  for (const l of dados.linhas) {
    if (l.t === 'pag') {
      novaPagina()
    } else if (l.t === 'esp') {
      y -= 6
    } else if (l.t === 'sep') {
      precisa(14)
      y -= 4
      corpo.push(`${CORES.linha} RG 0.8 w ${MARGEM} ${y.toFixed(2)} m ${MAXX} ${y.toFixed(2)} l S`)
      y -= 10
    } else if (l.t === 't') {
      const tam = l.n === 'capa' ? 8.5 : 9.5
      const neg = l.n === 'capa'
      for (const ln of quebrar(l.x, MAXX - MARGEM, neg)) {
        precisa(14)
        texto(ln, MARGEM, y - tam, tam, neg, l.n === 'capa' ? CORES.apagado : CORES.tinta)
        y -= tam + 4
      }
    } else if (l.t === 'h') {
      precisa(26)
      y -= 4
      texto(l.x, MARGEM, y - 13, 12.5, true, CORES.primario)
      y -= 18
      corpo.push(`${CORES.linha} RG 0.8 w ${MARGEM} ${y.toFixed(2)} m ${MAXX} ${y.toFixed(2)} l S`)
      y -= 4
    } else if (l.t === 'kv') {
      const vs = quebrar(l.v, MAXX - MARGEM - 150, false)
      precisa(vs.length * 12 + 4)
      texto(l.k, MARGEM, y - 9.5, 9.5, true, CORES.tinta)
      vs.forEach((v, i) => {
        texto(v, MARGEM + 150, y - 9.5 - i * 12, 9.5, false, CORES.tinta)
      })
      y -= Math.max(1, vs.length) * 12 + 2
    } else if (l.t === 'tab') {
      const cw = larguras(l.w)
      const alturasLinhas = l.c.map((cel) =>
        Math.max(...cel.map((c, i) => quebrar(c, cw[i] - 6, i === 0).length)),
      )
      for (let r = 0; r < l.c.length; r++) {
        const alt = alturasLinhas[r] * 11 + 6
        precisa(alt + 2)
        if (r === 0) {
          corpo.push(
            `${CORES.fundo} rg ${MARGEM} ${(y - alt).toFixed(2)} ${MAXX - MARGEM} ${alt.toFixed(2)} re f`,
          )
        }
        // linhas verticais + horizontais
        let x = MARGEM
        for (let i = 0; i < cw.length; i++) {
          const pedacos = quebrar(l.c[r][i], cw[i] - 6, r === 0)
          pedacos.forEach((p, j) => {
            texto(p, x + 3, y - 9 - j * 11, 8.2, r === 0, r === 0 ? CORES.tinta : CORES.tinta)
          })
          x += cw[i]
        }
        y -= alt
        corpo.push(
          `${CORES.linha} RG 0.5 w ${MARGEM} ${y.toFixed(2)} m ${MAXX} ${y.toFixed(2)} l S`,
        )
      }
      y -= 8
    }
  }
  novaPagina()

  const totalPag = nPag
  const objs: string[] = []
  const kids = paginas.map((_, i) => `${4 + i * 2} 0 R`).join(' ')

  objs.push('<< /Type /Catalog /Pages 2 0 R >>')
  objs.push(`<< /Type /Pages /Count ${totalPag} /Kids [${kids}] >>`)
  // cada página: objeto par (conteúdo) e ímpar (page); começa em 3
  let prox = 3
  const pagRefs: string[] = []
  for (let i = 0; i < paginas.length; i++) {
    const conteudoRef = prox + 1
    pagRefs.push(`${prox} 0 R`)
    objs[pagRefs.length === 1 ? 1 : objs.length] = '' // placeholder removível
    prox += 2
  }
  // reconstrói: catálogo(1), pages(2), [page(3) content(4) page(5) content(6)...]
  // refs calculadas: página i → obj 3+2i, conteúdo 4+2i.
  objs.length = 2
  for (let i = 0; i < paginas.length; i++) {
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W.toFixed(2)} ${A4_H.toFixed(2)}] /Resources << /Font << /F1 100 0 R /F2 101 0 R >> >> /Contents ${4 + 2 * i} 0 R >>`,
    )
    objs.push(`<< /Length ${paginas[i].length} >>\nstream\n${paginas[i]}\nendstream`)
  }
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  objs.push(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  )

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
  for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`

  const bytes = new Uint8Array(pdf.length)
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff
  return bytes
}

// ----------------------------------------------------------------- conversão de acentos (WinAnsi)

// WinAnsiEncoding cobre o português direto (á à â ã ç é ê í ó ô õ ú), desde que os
// bytes do texto fiquem no código 1252 (e não UTF-8). Converto aqui:
function winAnsi(bytesIn: Uint8Array): Uint8Array {
  const dec = new TextDecoder('utf-8')
  const s = dec.decode(bytesIn)
  const out: number[] = []
  for (const ch of s) {
    const cp = ch.codePointAt(0)!
    if (cp < 0x80) out.push(cp)
    else {
      const mapa: Record<string, number> = {
        á: 0xe1,
        à: 0xe0,
        â: 0xe2,
        ã: 0xe3,
        ä: 0xe4,
        å: 0xe5,
        é: 0xe9,
        è: 0xe8,
        ê: 0xea,
        ë: 0xeb,
        í: 0xed,
        ì: 0xec,
        î: 0xef,
        ï: 0xef,
        ó: 0xf3,
        ò: 0xf2,
        ô: 0xf4,
        õ: 0xf5,
        ö: 0xf6,
        ú: 0xfa,
        ù: 0xf9,
        û: 0xfb,
        ü: 0xfc,
        ç: 0xe7,
        ñ: 0xf1,
        Á: 0xc1,
        À: 0xc0,
        Â: 0xc2,
        Ã: 0xc3,
        Ä: 0xc4,
        É: 0xc9,
        È: 0xc8,
        Ê: 0xca,
        Ë: 0xcb,
        Í: 0xcd,
        Ì: 0xcc,
        Î: 0xce,
        Ï: 0xcf,
        Ó: 0xd3,
        Ò: 0xd2,
        Ô: 0xd4,
        Õ: 0xd5,
        Ö: 0xd6,
        Ú: 0xda,
        Ù: 0xd9,
        Û: 0xdb,
        Ü: 0xdc,
        Ç: 0xc7,
        Ñ: 0xd1,
        '–': 0x96,
        '—': 0x97,
        '’': 0x92,
        '‘': 0x91,
        '“': 0x93,
        '”': 0x94,
        '·': 0xb7,
        '•': 0x95,
        '…': 0x85,
        ª: 0xaa,
        º: 0xba,
        '°': 0xb0,
      }
      out.push(mapa[ch] ?? 0x3f)
    }
  }
  return new Uint8Array(out)
}

// ----------------------------------------------------------------- envio

/** Gera o PDF da análise completa e envia para o e-mail da conta logada. */
export async function enviarPdfAnalise(
  pl: Planejamento,
  mapa: Map<number, Estrategia>,
): Promise<{ ok: boolean; email: string }> {
  const dados = montarAnalise(pl, mapa)
  const bytes = winAnsi(montarPdf(dados))
  const base64 = base64De(bytes)
  return pedir(`/backend/v1/pt/enviar-pdf/${pl.id}`, {
    method: 'POST',
    body: JSON.stringify({ arquivo: base64, nomeArquivo: dados.nomeArquivo }),
  })
}

function base64De(bytes: Uint8Array): string {
  let s = ''
  const CH = 0x8000
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(i, i + CH)) as unknown as number[],
    )
  }
  return btoa(s)
}
