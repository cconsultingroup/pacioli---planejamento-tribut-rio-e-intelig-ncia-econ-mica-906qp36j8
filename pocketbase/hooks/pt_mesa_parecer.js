// Mesa de agentes — PASSO 3: um especialista por requisição.
// Chamar os quatro de uma vez estoura o tempo da rota; um por vez o front encadeia.
// O hook não confia no modelo: normaliza todo número (nada negativo, nada inventado como zero).
routerAdd(
  'POST',
  '/backend/v1/pt/mesa/{execucao}/parecer',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    if (e.auth.get('ativo') === false) return e.json(403, { erro: 'Usuário inativo.' })

    const idExecucao = e.request.pathValue('execucao')
    if (!/^[a-z0-9]{15}$/.test(idExecucao)) return e.json(404, { erro: 'Rodada não encontrada.' })

    const corpo = e.requestInfo().body || {}
    const papel = String(corpo.papel || '')
    const SLUGS = {
      tributario: 'pacioli-mesa-tributario',
      societario: 'pacioli-mesa-societario',
      negocios: 'pacioli-mesa-negocios',
    }
    if (!Object.prototype.hasOwnProperty.call(SLUGS, papel))
      return e.json(422, { erro: 'Papel inválido: use tributario, societario ou negocios.' })

    let exec
    try {
      exec = $app.findRecordById('pt_mesa_execucoes', idExecucao)
    } catch (err) {
      return e.json(404, { erro: 'Rodada não encontrada.' })
    }

    const lerJson = (rec, campo, vazio) => {
      try {
        const v = rec.get(campo)
        if (Array.isArray(v)) return v
        if (v && typeof v === 'object') return v
        let s = ''
        if (typeof v === 'string') s = v
        else if (v && typeof v.length === 'number')
          for (let i = 0; i < v.length; i++) s += String.fromCharCode(v[i])
        if (!s) return vazio
        const p = JSON.parse(s)
        return p === null || p === undefined ? vazio : p
      } catch (err) {
        return vazio
      }
    }

    const contexto = lerJson(exec, 'contexto', {})
    const todasFontes = lerJson(exec, 'fontes', [])
    // O especialista recebe as fontes do seu papel.
    const minhas = todasFontes.filter((f) => f.papel === papel)

    const numero = (v) => {
      if (v === null || v === undefined || v === '') return null
      const n = typeof v === 'number' ? v : Number(String(v).replace(/\./g, '').replace(',', '.'))
      if (!isFinite(n) || n < 0 || n > 1e13) return null
      return Math.round(n * 100) / 100
    }
    const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
    const listaTexto = (v, max, teto) =>
      Array.isArray(v)
        ? v
            .map((x) => texto(x, max))
            .filter(Boolean)
            .slice(0, teto)
        : []

    const inicio = Date.now()
    let bruto = ''
    let conteudo = null
    let erroModelo = ''

    try {
      const pedido = {
        papel: papel,
        contexto: contexto,
        fontes: minhas.map((f) => ({
          id: f.id,
          titulo: f.titulo,
          url: f.url,
          estado: f.estado,
          trecho: f.trecho || '',
        })),
        regraEconomica:
          'A mudança só entra no plano se o benefício fiscal em 36 meses superar o custo completo da mudança em 36 meses. Custo que você não conhece vai como null, nunca como zero.',
      }
      const r = $ai.agent(SLUGS[papel]).chat({
        user_id: e.auth.id,
        message: JSON.stringify(pedido),
      })
      bruto = String((r && r.content) || '')
      const limpo = bruto
        .trim()
        .replace(/^\x60{3}(?:json)?\s*/i, '')
        .replace(/\s*\x60{3}$/i, '')
      const analise = JSON.parse(limpo)
      if (!analise || typeof analise !== 'object' || !Array.isArray(analise.propostas))
        throw new Error('O agente não devolveu a lista de propostas.')

      const propostas = analise.propostas
        .filter((p) => p && texto(p.titulo, 200))
        .slice(0, 8)
        .map((p, i) => {
          const meses = numero(p.mesesAteOperar)
          return {
            ref: texto(p.ref, 12) || papel.slice(0, 1).toUpperCase() + (i + 1),
            papel: papel,
            titulo: texto(p.titulo, 220),
            tese: texto(p.tese, 2400),
            baseLegal: texto(p.baseLegal, 2400),
            fontes: Array.isArray(p.fontes)
              ? p.fontes.map((x) => String(x)).filter((x) => minhas.some((f) => f.id === x))
              : [],
            elegibilidade: ['evidenciada', 'pendente', 'descartada'].includes(p.elegibilidade)
              ? p.elegibilidade
              : 'pendente',
            risco: ['baixo', 'medio', 'alto', 'critico'].includes(p.risco)
              ? p.risco
              : 'indeterminado',
            premissas: texto(p.premissas, 2000),
            dadosFaltantes: texto(p.dadosFaltantes, 1200),
            economiaFiscalAnual: numero(p.economiaFiscalAnual),
            custoImplantacao: numero(p.custoImplantacao),
            custoAnual: numero(p.custoAnual),
            mesesAteOperar: meses === null ? null : Math.min(36, Math.round(meses)),
            chaveBase: texto(p.chaveBase, 120) || papel + '-' + (i + 1),
            impactoOperacional: texto(p.impactoOperacional, 1600),
            proximoPasso: texto(p.proximoPasso, 1200),
          }
        })

      const custos = Array.isArray(analise.custos)
        ? analise.custos
            .filter((c) => c && texto(c.descricao, 200))
            .slice(0, 40)
            .map((c, i) => ({
              ref: texto(c.ref, 12) || 'C' + (i + 1),
              tipo: texto(c.tipo, 80),
              descricao: texto(c.descricao, 400),
              valor: numero(c.valor),
              valorAnual: numero(c.valorAnual),
              base: texto(c.base, 600),
              confianca: ['alta', 'media', 'baixa', 'hipotese'].includes(c.confianca)
                ? c.confianca
                : 'hipotese',
            }))
        : []

      conteudo = {
        papel: papel,
        resumo: texto(analise.resumo, 2000),
        lacunas: listaTexto(analise.lacunas, 400, 12),
        propostas: propostas,
        custos: custos,
        fontesUsadas: minhas
          .filter((f) => f.estado === 'consultada')
          .map((f) => ({ id: f.id, titulo: f.titulo, url: f.url })),
        duracaoMs: Date.now() - inicio,
        em: new Date().toISOString(),
      }
    } catch (err) {
      erroModelo = String((err && err.message) || err).slice(0, 900)
      $app.logger().warn('Mesa: parecer falhou', 'papel', papel, 'erro', erroModelo)
    }

    try {
      // Um parecer por papel e por rodada: regravar substitui, não duplica.
      let registro = null
      try {
        registro = $app.findFirstRecordByFilter(
          'pt_mesa_pareceres',
          'execucao = {:exec} && papel = {:papel}',
          { exec: idExecucao, papel: papel },
        )
      } catch (err) {
        registro = null
      }
      if (!registro) registro = new Record($app.findCollectionByNameOrId('pt_mesa_pareceres'))
      registro.set('execucao', idExecucao)
      registro.set('papel', papel)
      registro.set('estado', conteudo ? 'concluido' : 'erro')
      registro.set('conteudo', conteudo || {})
      registro.set('bruto', bruto.slice(0, 59000))
      registro.set('erro', erroModelo)
      registro.set('duracao_ms', Date.now() - inicio)
      registro.set('modelo', SLUGS[papel])
      $app.save(registro)

      if (!conteudo)
        return e.json(502, {
          papel: papel,
          erro:
            'O especialista ' +
            papel +
            ' não devolveu um parecer válido. A resposta bruta ficou registrada na rodada.',
        })
      return e.json(200, { papel: papel, parecer: conteudo })
    } catch (err) {
      $app.logger().error('Mesa: falha ao gravar o parecer', 'erro', String(err))
      return e.json(500, { erro: 'O parecer foi gerado, mas não pôde ser gravado.' })
    }
  },
  $apis.requireAuth('users'),
)
