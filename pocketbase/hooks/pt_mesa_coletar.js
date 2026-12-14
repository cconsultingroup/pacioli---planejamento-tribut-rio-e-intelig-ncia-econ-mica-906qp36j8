// Mesa de agentes — PASSO 2: coleta as fontes oficiais que os especialistas vão poder citar.
// Só páginas oficiais (gov.br, leg.br e afins). A falha de uma página não invalida as outras:
// cada uma vira um item com o estado real e a proposta que dependia dela fica com a base a confirmar.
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
      try {
        const r = $http.send({
          url: url,
          method: 'GET',
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Pacioli/1.0)' },
          timeout: 6,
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
          trecho = visivel(principal ? principal[1] : html).slice(0, 5000)
          if (trecho.length >= 120) estado = 'consultada'
        }
      } catch (err) {
        // A falha de uma página não derruba a coleta.
      }
      fontes.push({
        id: 'F' + (fontes.length + 1),
        papel: papel,
        titulo: titulo,
        url: url,
        estado: estado,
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
      'Câmara dos Deputados — Lei Complementar 123/2006 (Simples Nacional)',
      'https://www2.camara.leg.br/legin/fed/leicom/2006/leicomplementar-123-14-dezembro-2006-548099-norma-pl.html',
    )
    consultar(
      'tributario',
      'CONFAZ — convênios e regimes especiais de ICMS',
      'https://www.confaz.fazenda.gov.br/legislacao/convenios',
    )

    // ---------------------------------------------------------------- societário
    consultar(
      'societario',
      'DREI — legislação do registro empresarial',
      'https://www.gov.br/empresas-e-negocios/pt-br/drei/legislacao',
    )
    consultar(
      'societario',
      'Receita Federal — bens e direitos e ganho de capital',
      'https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/bens-e-direitos',
    )

    // ---------------------------------------------------------------- negócios
    consultar(
      'negocios',
      'IBGE/CONCLA — classificação oficial CNAE',
      'https://concla.ibge.gov.br/busca-online-cnae.html',
    )
    consultar(
      'negocios',
      'Gov.br — abrir e manter empresa',
      'https://www.gov.br/empresas-e-negocios/pt-br',
    )

    if (!fontes.some((f) => f.estado === 'consultada'))
      avisos.push(
        'Nenhuma página oficial respondeu nesta coleta. Os especialistas vão trabalhar sem fonte externa e marcar a base legal como pendente.',
      )
    else if (fontes.some((f) => f.estado !== 'consultada'))
      avisos.push(
        'Algumas páginas oficiais não responderam nesta coleta: as propostas que dependiam delas ficam com a base legal a confirmar.',
      )
    avisos.push(
      'A coleta lê apenas páginas oficiais. Legislação estadual e municipal do caso precisa ser confirmada no portal do fisco correspondente antes de executar qualquer proposta.',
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
