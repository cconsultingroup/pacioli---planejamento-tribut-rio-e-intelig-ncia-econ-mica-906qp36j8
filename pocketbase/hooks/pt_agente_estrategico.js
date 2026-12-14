routerAdd(
  'POST',
  '/backend/v1/pt/agente-estrategico/{id}',
  (e) => {
    if (!e.auth || e.auth.collection().name !== 'users')
      return e.json(401, { erro: 'Sessão expirada.' })
    const papel = e.auth.getString('role')
    if (e.auth.get('ativo') === false || (papel && papel !== 'dev' && papel !== 'tributarista'))
      return e.json(403, { erro: 'Acesso restrito à equipe técnica ativa.' })

    const id = e.request.pathValue('id')
    if (!/^[a-z0-9]{15}$/.test(id)) return e.json(404, { erro: 'Planejamento não encontrado.' })
    let planejamento
    try {
      planejamento = $app.findRecordById('pt_planejamentos', id)
      if (!$app.canAccessRecord(planejamento, e.requestInfo(), planejamento.collection().viewRule))
        return e.json(404, { erro: 'Planejamento não encontrado.' })
    } catch (err) {
      return e.json(404, { erro: 'Planejamento não encontrado.' })
    }

    const pedido = e.requestInfo().body || {}
    const objetivo = typeof pedido.objetivo === 'string' ? pedido.objetivo.trim() : ''
    const escopo = pedido.escopo
    const foco = pedido.foco
    if (
      objetivo.length > 2500 ||
      !['brasil', 'uruguai', 'haiti', 'todos'].includes(escopo) ||
      !['incentivos', 'societario', 'operacao', 'regimes'].includes(foco)
    )
      return e.json(422, { erro: 'Confira o foco, o território e o limite de 2.500 caracteres.' })

    let dados
    try {
      dados = JSON.parse(planejamento.getString('dados') || '{}') || {}
    } catch (err) {
      return e.json(422, { erro: 'Os dados salvos do planejamento estão ilegíveis.' })
    }
    const perfil = dados.perfil || {}
    const atual = dados.atual || {}
    const uf = String(pedido.uf || perfil.uf || '')
      .trim()
      .toUpperCase()
    const ufs = {
      AC: 'Acre',
      AL: 'Alagoas',
      AP: 'Amapá',
      AM: 'Amazonas',
      BA: 'Bahia',
      CE: 'Ceará',
      DF: 'Distrito Federal',
      ES: 'Espírito Santo',
      GO: 'Goiás',
      MA: 'Maranhão',
      MT: 'Mato Grosso',
      MS: 'Mato Grosso do Sul',
      MG: 'Minas Gerais',
      PA: 'Pará',
      PB: 'Paraíba',
      PR: 'Paraná',
      PE: 'Pernambuco',
      PI: 'Piauí',
      RJ: 'Rio de Janeiro',
      RN: 'Rio Grande do Norte',
      RS: 'Rio Grande do Sul',
      RO: 'Rondônia',
      RR: 'Roraima',
      SC: 'Santa Catarina',
      SP: 'São Paulo',
      SE: 'Sergipe',
      TO: 'Tocantins',
    }
    if (pedido.uf && !Object.prototype.hasOwnProperty.call(ufs, uf))
      return e.json(422, { erro: 'Informe uma UF válida.' })

    const contexto = {
      periodo: planejamento.getString('periodo'),
      perfil: {
        uf: perfil.uf,
        municipio: perfil.municipio,
        cnae: perfil.cnae,
        atividade: perfil.atividade,
        regime: perfil.regime,
        receitaAnual: perfil.receitaAnual,
        receitaServicos: perfil.receitaServicos,
        lucroContabil: perfil.lucroContabil,
        folhaAnual: perfil.folhaAnual,
        empregados: perfil.empregados,
        comprasCreditaveis: perfil.comprasCreditaveis,
        investimentoAnual: perfil.investimentoAnual,
        passivoTributario: perfil.passivoTributario,
        prejuizoFiscal: perfil.prejuizoFiscal,
        setores: perfil.setores,
        operacoes: perfil.operacoes,
        societario: perfil.societario,
      },
      atual: { anoReferencia: atual.anoReferencia, valores: atual.valores },
      premissas: dados.premissas,
    }

    const fontes = []
    const avisos = []
    const consultadoEm = new Date().toISOString()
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

    function registrar(titulo, url, estado, trecho) {
      if (fontes.some((fonte) => fonte.url === url)) return
      fontes.push({ id: 'F' + (fontes.length + 1), titulo, url, estado, trecho })
    }

    function consultar(titulo, url) {
      let trecho = ''
      try {
        const r = $http.send({ url, method: 'GET', timeout: 4 })
        if (r.statusCode >= 200 && r.statusCode < 300) {
          const html = new TextDecoder().decode(Uint8Array.from(r.body).slice(0, 1500000))
          if (
            /<title[^>]*>[^<]*(verifica.{0,15}seguran|access denied|just a moment|página não encontrada)/i.test(
              html,
            )
          )
            throw new Error('Página indisponível')
          const principal = html.match(
            /<(?:main|article)\b[^>]*>([\s\S]*?)<\/(?:main|article)\s*>/i,
          )
          trecho = visivel(principal ? principal[1] : html).slice(0, 5500)
        }
      } catch (err) {
        // A falha de uma fonte não invalida as demais.
      }
      registrar(
        titulo,
        url,
        trecho.length >= 120 ? 'consultada' : 'indisponivel',
        trecho.length >= 120 ? trecho : '',
      )
    }

    const fontesBrasil = {
      incentivos: [
        'CONFAZ — convênios ICMS',
        'https://www.confaz.fazenda.gov.br/legislacao/convenios',
      ],
      societario: [
        'DREI — legislação do registro empresarial',
        'https://www.gov.br/empresas-e-negocios/pt-br/drei/legislacao',
      ],
      operacao: [
        'IBGE/CONCLA — classificação oficial CNAE',
        'https://concla.ibge.gov.br/busca-online-cnae.html',
      ],
      regimes: [
        'Câmara dos Deputados — Lei Complementar 123',
        'https://www2.camara.leg.br/legin/fed/leicom/2006/leicomplementar-123-14-dezembro-2006-548099-norma-pl.html',
      ],
    }
    consultar(fontesBrasil[foco][0], fontesBrasil[foco][1])
    if (escopo === 'brasil') {
      consultar(
        'Receita Federal — Reforma Tributária',
        'https://www.gov.br/receitafederal/pt-br/assuntos/reforma-tributaria',
      )
    } else {
      consultar(
        'Receita Federal — acordos para evitar dupla tributação',
        'https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/legislacao/acordos-internacionais/acordos-para-evitar-a-dupla-tributacao/acordos-para-evitar-a-dupla-tributacao',
      )
    }
    if (escopo === 'uruguai' || escopo === 'todos')
      consultar(
        'DGI Uruguai — tributação internacional',
        'https://www.gub.uy/direccion-general-impositiva/tributacion-internacional',
      )
    if (escopo === 'haiti' || escopo === 'todos')
      consultar(
        'DGI Haiti — declaração do imposto sobre a renda',
        'https://dgi.gouv.ht/dgi_sev/declaration-definitive-impot-revenu/',
      )

    const termos = {
      incentivos: 'incentivo fiscal ICMS ISS regime especial',
      societario: 'registro empresarial holding reorganização sociedades',
      operacao: 'CNAE atividade econômica inscrição filial legislação tributária',
      regimes: 'regimes tributários Simples Nacional Lucro Presumido Lucro Real IBS CBS',
    }
    const territorio = Object.prototype.hasOwnProperty.call(ufs, uf) ? ufs[uf] : ''
    const municipio = String(perfil.municipio || '').trim()
    // Só inclui a localidade cadastrada na pesquisa da própria UF.
    const cidade =
      !pedido.uf && /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ .'-]{1,75}$/.test(municipio)
        ? municipio
        : ''
    const consultaBrasil = [
      termos[foco],
      territorio || 'Brasil',
      cidade,
      '(site:gov.br OR site:leg.br)',
    ]
      .filter(Boolean)
      .join(' ')
    const buscas = [consultaBrasil]
    if (escopo === 'uruguai' || escopo === 'todos')
      buscas.push(
        'incentivos inversión sociedades tributación internacional (site:gub.uy OR site:impo.com.uy)',
      )
    if (escopo === 'haiti' || escopo === 'todos')
      buscas.push('impôt société investissements avantages fiscaux site:gouv.ht')

    const chave = $secrets.get('PACIOLI_BRAVE_SEARCH_API_KEY')
    if (chave) {
      for (const consulta of buscas) {
        try {
          const resposta = $http.send({
            url:
              'https://api.search.brave.com/res/v1/web/search?count=8&q=' +
              encodeURIComponent(consulta),
            method: 'GET',
            headers: { Accept: 'application/json', 'X-Subscription-Token': chave },
            timeout: 4,
          })
          if (resposta.statusCode !== 200) throw new Error('Busca indisponível')
          const itens = resposta.json?.web?.results || []
          let total = 0
          for (const item of itens) {
            if (
              total >= 3 ||
              typeof item.url !== 'string' ||
              !/^https:\/\/(?:[a-z0-9-]+\.)*(?:gov\.br|leg\.br|jus\.br|gub\.uy|impo\.com\.uy|gouv\.ht)(?:\/|$)/i.test(
                item.url,
              )
            )
              continue
            registrar(
              visivel(String(item.title || 'Resultado oficial')).slice(0, 200),
              item.url,
              'busca',
              visivel(String(item.description || '')).slice(0, 800),
            )
            total++
          }
          if (!total)
            avisos.push('A busca ampliada não encontrou resultados oficiais para ' + consulta + '.')
        } catch (err) {
          avisos.push('A busca ampliada ficou indisponível para ' + consulta + '.')
        }
      }
    } else {
      avisos.push(
        'Busca ampliada desativada. A consulta usa páginas oficiais selecionadas e a análise pode exigir confirmação adicional em portais estaduais ou municipais.',
      )
    }

    if (fontes.some((f) => f.estado === 'indisponivel'))
      avisos.push(
        'Algumas páginas oficiais não responderam ou não forneceram texto nesta consulta.',
      )

    const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
    const brl = (valor) =>
      typeof valor === 'number' && isFinite(valor) && valor >= 0 && valor <= 1e12 ? valor : null
    const arredondar = (valor) => Math.round(valor * 100) / 100

    function calcular(item, tipo) {
      const v = item || {}
      const economiaAnual = brl(v.economiaAnual)
      const ganhoOperacionalAnual = brl(v.ganhoOperacionalAnual)
      const implantacao = brl(v.implantacao)
      const manutencaoAnual = brl(v.manutencaoAnual)
      const mesesAtivos =
        Number.isInteger(v.mesesAtivos) && v.mesesAtivos >= 0 && v.mesesAtivos <= 36
          ? v.mesesAtivos
          : null
      const completos = [
        economiaAnual,
        ganhoOperacionalAnual,
        implantacao,
        manutencaoAnual,
        mesesAtivos,
      ].every((valor) => valor !== null)
      const base = {
        tipo,
        economiaAnual,
        ganhoOperacionalAnual,
        implantacao,
        manutencaoAnual,
        mesesAtivos,
      }
      if (!completos) return { ...base, custos: null, fiscal: null, liquido: null, payback: null }
      const custos = arredondar(implantacao + (manutencaoAnual * mesesAtivos) / 12)
      const fiscal = arredondar((economiaAnual * mesesAtivos) / 12)
      const liquido = arredondar(fiscal + (ganhoOperacionalAnual * mesesAtivos) / 12 - custos)
      const caixaMensal = (economiaAnual + ganhoOperacionalAnual - manutencaoAnual) / 12
      const payback =
        caixaMensal > 0 && mesesAtivos > 0
          ? Math.ceil(36 - mesesAtivos + implantacao / caixaMensal)
          : null
      return { ...base, custos, fiscal, liquido, payback }
    }

    function montar(a) {
      const ids = Array.isArray(a.fontes)
        ? fontes
            .filter((f) => f.estado !== 'indisponivel' && a.fontes.includes(f.id))
            .map((f) => f.id)
        : []
      const baseLegal = texto(a.baseLegal, 2400)
      const elegibilidade =
        a.elegibilidade === 'descartada'
          ? 'descartada'
          : a.elegibilidade === 'evidenciada' &&
              baseLegal &&
              fontes.some((f) => ids.includes(f.id) && f.estado === 'consultada')
            ? 'evidenciada'
            : 'pendente'
      const risco = ['baixo', 'medio', 'alto', 'critico'].includes(a.risco)
        ? a.risco
        : 'indeterminado'
      const fiscal = a.finalidade !== 'operacional'
      const itens = Array.isArray(a.cenarios) ? a.cenarios : []
      const cenarios = ['pessimista', 'base', 'otimista'].map((tipo) =>
        calcular(
          itens.find((v) => v && v.tipo === tipo),
          tipo,
        ),
      )
      const passa = (c) => c.liquido > 0 && (!fiscal || c.fiscal > c.custos)
      let decisao = 'Em validação'
      if (elegibilidade === 'descartada' || risco === 'critico') decisao = 'Descartada'
      else if (cenarios[1].liquido !== null && !passa(cenarios[1]))
        decisao = 'Sem ganho suficiente no cenário base'
      else if (
        elegibilidade === 'evidenciada' &&
        a.dadosConfirmados === true &&
        ['baixo', 'medio'].includes(risco) &&
        passa(cenarios[0]) &&
        passa(cenarios[1])
      )
        decisao = 'Elegível para revisão técnica'
      return {
        titulo: texto(a.titulo, 200),
        mudanca: texto(a.mudanca, 1600),
        baseLegal,
        fontes: ids,
        elegibilidade,
        risco,
        decisao,
        finalidade: fiscal ? 'Fiscal' : 'Operacional',
        cenarios,
        premissas: texto(a.premissas, 2000),
        proximosPassos: texto(a.proximosPassos, 1600),
      }
    }

    try {
      const resultado = $ai.agent('planejamento-tributario-estrategico').chat({
        user_id: e.auth.id,
        message: JSON.stringify({
          objetivo,
          escopo,
          foco,
          territorio,
          contexto,
          consultadoEm,
          fontes,
        }),
      })
      const bruto = resultado.content.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, '')
      const analise = JSON.parse(bruto)
      if (!analise || typeof analise.resumo !== 'string' || !Array.isArray(analise.alternativas))
        throw new Error('Formato inesperado do agente')
      return e.json(200, {
        resumo: texto(analise.resumo, 2600),
        pendencias: Array.isArray(analise.pendencias)
          ? analise.pendencias
              .slice(0, 10)
              .map((p) => texto(p, 500))
              .filter(Boolean)
          : [],
        alternativas: analise.alternativas
          .filter((a) => a && texto(a.titulo, 200))
          .slice(0, 5)
          .map(montar),
        fontes: fontes.map(({ id, titulo, url, estado }) => ({ id, titulo, url, estado })),
        avisos,
        consultadoEm,
      })
    } catch (err) {
      $app.logger().warn('Falha na análise do agente tributário estratégico')
      return e.json(502, {
        erro: 'O agente não retornou uma análise válida. Tente novamente em alguns instantes.',
      })
    }
  },
  $apis.requireAuth(),
)
