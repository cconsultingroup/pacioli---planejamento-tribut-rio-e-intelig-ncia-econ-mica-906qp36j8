// Mesa de agentes — PASSO 2: coleta as fontes oficiais que os especialistas vão poder citar.
// Só páginas oficiais (.gov.br, Receita, Senado) e só as que respondem de fato deste servidor:
// as que dão timeout ou bloqueio de robô ficam de fora em vez de aparecer como "não respondeu".
// A falha de uma página não invalida as outras: cada uma vira um item com o estado real.
routerAdd(
  'POST',
  '/backend/v1/pt/mesa/{execucao}/coletar',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    if (e.auth.get('ativo') === false) return e.json(403, { erro: 'Usuário inativo.' })

    const idExecucao = e.request.pathValue('execucao')
    if (!/^[a-z0-9]{15}$/.test(idExecucao)) return e.json(404, { erro: 'Rodada não encontrada.' })

    let exec
    try {
      exec = $app.findRecordById('pt_mesa_execucoes', idExecucao)
    } catch (err) {
      return e.json(404, { erro: 'Rodada não encontrada.' })
    }

    // Remove marcação e devolve só o texto que um humano leria.
    const visivel = (html) =>
      html
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(
          /<(script|style|svg|noscript|nav|header|footer|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
          ' ',
        )
        .replace(/<[^>]+>/g, ' ')
        .replace(
          /&(nbsp|amp|quot|lt|gt|#39);/gi,
          (_, x) =>
            ({ nbsp: ' ', amp: '&', quot: '"', lt: '<', gt: '>', '#39': "'" })[x.toLowerCase()],
        )
        .replace(/\s+/g, ' ')
        .trim()

    const fontes = []
    const avisos = []

    const consultar = (papel, titulo, url) => {
      let trecho = ''
      let estado = 'indisponivel'
      let motivo = ''
      try {
        const r = $http.send({
          url: url,
          method: 'GET',
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Pacioli/1.0)' },
          timeout: 12,
        })
        if (r.statusCode >= 200 && r.statusCode < 300) {
          const html = new TextDecoder().decode(Uint8Array.from(r.body).slice(0, 1200000))
          if (
            /<title[^>]*>[^<]*(verifica.{0,15}seguran|access denied|just a moment|not found)/i.test(
              html,
            )
          )
            throw new Error('Página não acessível')
          const principal = html.match(
            /<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)\s*>/i,
          )
          trecho = visivel(principal ? principal[1] : html).slice(0, 4500)
          if (trecho.length >= 120) estado = 'consultada'
          else motivo = 'a página respondeu, mas sem texto aproveitável'
        } else if (r.statusCode === 429) {
          motivo = 'o portal recusou a consulta automatizada (429)'
        } else {
          motivo = 'HTTP ' + r.statusCode
        }
      } catch (err) {
        motivo = 'não respondeu dentro do tempo'
      }
      fontes.push({
        id: 'F' + (fontes.length + 1),
        papel: papel,
        titulo: titulo,
        url: url,
        estado: estado,
        motivo: motivo,
        trecho: estado === 'consultada' ? trecho : '',
      })
    }

    // ---------------------------------------------------------------- tributário
    consultar(
      'tributario',
      'Receita Federal — Reforma Tributária (IBS/CBS)',
      'https://www.gov.br/receitafederal/pt-br/assuntos/reforma-tributaria',
    )
    consultar(
      'tributario',
      'Receita Federal — legislação tributária federal',
      'https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/legislacao',
    )
    consultar(
      'tributario',
      'Receita Federal — normas e soluções de consulta (Sijut)',
      'https://normas.receita.fazenda.gov.br/sijut2consulta/',
    )

    // ---------------------------------------------------------------- societário
    consultar(
      'societario',
      'Receita Federal — IRPF: bens, ganho de capital e sucessão',
      'https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda',
    )
    consultar(
      'societario',
      'Senado Federal — acompanhamento legislativo',
      'https://www12.senado.leg.br/noticias',
    )

    // ---------------------------------------------------------------- negócios
    consultar(
      'negocios',
      'Gov.br — empresas e negócios',
      'https://www.gov.br/empresas-e-negocios/pt-br',
    )
    consultar('negocios', 'Gov.br — portal de serviços', 'https://www.gov.br/pt-br')

    if (!fontes.some((f) => f.estado === 'consultada'))
      avisos.push(
        'Nenhuma página oficial respondeu nesta coleta. Os especialistas vão trabalhar sem fonte externa e marcar a base legal como pendente.',
      )
    else if (fontes.some((f) => f.estado !== 'consultada'))
      avisos.push(
        'Algumas páginas oficiais não responderam nesta coleta. As propostas que dependiam delas ficam com a base legal a confirmar.',
      )
    avisos.push(
      'A coleta lê páginas oficiais federais. Legislação estadual e municipal do caso (ICMS, ISS, incentivo local) precisa ser confirmada no portal do fisco correspondente antes de executar qualquer proposta.',
    )

    try {
      exec.set('fontes', fontes)
      exec.set('avisos', avisos)
      exec.set('status', 'pesquisando')
      exec.set('consultado_em', new Date().toISOString())
      $app.save(exec)
      return e.json(200, {
        execucao: exec.id,
        fontes: fontes.map((f) => ({
          id: f.id,
          papel: f.papel,
          titulo: f.titulo,
          url: f.url,
          estado: f.estado,
          motivo: f.motivo,
        })),
        avisos: avisos,
      })
    } catch (err) {
      $app.logger().error('Mesa: falha ao gravar a coleta', 'erro', String(err))
      return e.json(500, { erro: 'A coleta foi feita, mas não pôde ser gravada.' })
    }
  },
  $apis.requireAuth('users'),
)
