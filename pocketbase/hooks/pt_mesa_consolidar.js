// Mesa de agentes — PASSO 4: consolidação e, sobretudo, o FILTRO ECONÔMICO.
// O consolidador (modelo) monta o plano; quem decide se cada item passa é este código:
// benefício fiscal em 36 meses tem de superar o custo completo da mudança em 36 meses.
// O modelo não tem voto no veredito. Número que falta deixa o item condicionado, nunca aprovado.
routerAdd(
  'POST',
  '/backend/v1/pt/mesa/{execucao}/consolidar',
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
    const avisos = lerJson(exec, 'avisos', [])

    // ---------------------------------------------------------------- pareceres
    const pareceres = []
    const papeis = ['tributario', 'societario', 'negocios']
    for (let i = 0; i < papeis.length; i++) {
      try {
        const r = $app.findFirstRecordByFilter(
          'pt_mesa_pareceres',
          'execucao = {:exec} && papel = {:papel}',
          { exec: idExecucao, papel: papeis[i] },
        )
        const c = lerJson(r, 'conteudo', {})
        if (c && Array.isArray(c.propostas)) pareceres.push({ papel: papeis[i], conteudo: c })
      } catch (err) {
        // papel ainda não pesquisado
      }
    }
    if (!pareceres.length)
      return e.json(422, {
        erro: 'Nenhum especialista concluiu o parecer. Rode os três antes de consolidar.',
      })

    // Índice dos refs: o consolidador só pode citar o que existe.
    const propostasPorRef = {}
    const custosPorRef = {}
    for (let i = 0; i < pareceres.length; i++) {
      const props = pareceres[i].conteudo.propostas || []
      for (let j = 0; j < props.length; j++) propostasPorRef[String(props[j].ref)] = props[j]
      const cs = pareceres[i].conteudo.custos || []
      for (let j = 0; j < cs.length; j++) custosPorRef[String(cs[j].ref)] = cs[j]
    }

    const arred = (v) => Math.round(v * 100) / 100
    const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null)
    // Goja não garante toLocaleString: formata à mão para a mensagem do veredito.
    const moeda = (v) => {
      const inteiro = Math.round(Math.abs(v))
      let s = String(inteiro)
      let saida = ''
      while (s.length > 3) {
        saida = '.' + s.slice(-3) + saida
        s = s.slice(0, -3)
      }
      return 'R$ ' + s + saida
    }

    // Economia de um conjunto de propostas, sem contar duas vezes a mesma base econômica.
    const calcularFiscal = (refs) => {
      const vistos = {}
      let total = 0
      let incompleto = false
      let meses = 36
      for (let i = 0; i < refs.length; i++) {
        const p = propostasPorRef[refs[i]]
        if (!p) continue
        const chave = String(p.chaveBase || refs[i])
        if (vistos[chave]) continue
        vistos[chave] = true
        const econ = num(p.economiaFiscalAnual)
        const espera = num(p.mesesAteOperar)
        if (econ === null || espera === null) {
          incompleto = true
          continue
        }
        const ativos = Math.max(0, 36 - espera)
        if (ativos < meses) meses = ativos
        total += (econ * ativos) / 12
      }
      return { total: arred(total), incompleto: incompleto, meses: meses }
    }

    // Custo de um conjunto de itens do catálogo de custos, no mesmo horizonte.
    const calcularCusto = (refs, mesesAtivos) => {
      let total = 0
      let incompleto = false
      for (let i = 0; i < refs.length; i++) {
        const c = custosPorRef[refs[i]]
        if (!c) continue
        const unico = num(c.valor)
        const anual = num(c.valorAnual)
        if (unico === null && anual === null) {
          incompleto = true
          continue
        }
        total += (unico || 0) + ((anual || 0) * mesesAtivos) / 12
      }
      return { total: arred(total), incompleto: incompleto }
    }

    // ---------------------------------------------------------------- modelo
    const inicio = Date.now()
    let bruto = ''
    let analise = null
    let erroModelo = ''
    try {
      const entrada = {
        contexto: contexto,
        pareceres: pareceres.map((p) => ({
          papel: p.papel,
          resumo: p.conteudo.resumo,
          lacunas: p.conteudo.lacunas,
          propostas: p.conteudo.propostas,
          custos: p.conteudo.custos || [],
        })),
        regraEconomica:
          'Só entra no plano o que se paga: benefício fiscal em 36 meses maior que o custo completo da mudança em 36 meses. Não invente número; use null.',
      }
      const r = $ai.agent('pacioli-mesa-consolidador').chat({
        user_id: e.auth.id,
        message: JSON.stringify(entrada),
      })
      bruto = String((r && r.content) || '')
      const limpo = bruto
        .trim()
        .replace(/^\x60{3}(?:json)?\s*/i, '')
        .replace(/\s*\x60{3}$/i, '')
      analise = JSON.parse(limpo)
      if (!analise || !Array.isArray(analise.plano))
        throw new Error('O consolidador não devolveu o plano.')
    } catch (err) {
      erroModelo = String((err && err.message) || err).slice(0, 900)
      $app.logger().warn('Mesa: consolidação falhou', 'erro', erroModelo)
      avisos.push(
        'O consolidador não respondeu nesta rodada. Os três pareceres ficaram salvos e a consolidação pode ser repetida sem refazer a pesquisa.',
      )
    }

    const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
    const listaTexto = (v, max, teto) =>
      Array.isArray(v)
        ? v
            .map((x) => texto(x, max))
            .filter(Boolean)
            .slice(0, teto)
        : []

    // ---------------------------------------------------------------- filtro
    const itens = []
    const basesUsadas = {}
    let ordem = 0
    const listaPlano = analise && Array.isArray(analise.plano) ? analise.plano.slice(0, 10) : []
    for (let k = 0; k < listaPlano.length; k++) {
      const item = listaPlano[k]
      if (!item || !texto(item.titulo, 200)) continue
      ordem++
      const refsFiscais = Array.isArray(item.refsFiscais)
        ? item.refsFiscais.map((x) => String(x)).filter((x) => propostasPorRef[x])
        : []
      const refsCusto = Array.isArray(item.refsCusto)
        ? item.refsCusto.map((x) => String(x)).filter((x) => custosPorRef[x])
        : []

      const fiscal = calcularFiscal(refsFiscais)
      const custo = calcularCusto(refsCusto, fiscal.meses)

      // Custo declarado na própria proposta serve de piso quando o catálogo veio vazio.
      let custoPropostas = 0
      let custoPropostaIncompleto = false
      for (let i = 0; i < refsFiscais.length; i++) {
        const p = propostasPorRef[refsFiscais[i]]
        const imp = num(p.custoImplantacao)
        const anu = num(p.custoAnual)
        if (imp === null && anu === null) custoPropostaIncompleto = true
        custoPropostas += (imp || 0) + ((anu || 0) * fiscal.meses) / 12
      }
      const custoTotal = arred(Math.max(custo.total, arred(custoPropostas)))
      const custoIncompleto = custo.incompleto || (custoPropostaIncompleto && custo.total === 0)

      const baseRepetida = []
      for (let i = 0; i < refsFiscais.length; i++) {
        const chave = String(propostasPorRef[refsFiscais[i]].chaveBase || refsFiscais[i])
        if (basesUsadas[chave]) baseRepetida.push(chave)
      }

      const liquido = arred(fiscal.total - custoTotal)
      let veredito = 'condicionada'
      let motivo = ''
      if (fiscal.incompleto || custoIncompleto || !refsFiscais.length) {
        veredito = 'condicionada'
        motivo = !refsFiscais.length
          ? 'O item não aponta nenhuma proposta dos especialistas: não há número a validar.'
          : 'Falta número de economia ou de custo para fechar a conta em 36 meses.'
      } else if (custoTotal >= fiscal.total) {
        veredito = 'reprovada'
        motivo =
          'O custo completo da mudança (' +
          moeda(custoTotal) +
          ') é maior ou igual ao benefício fiscal em 36 meses (' +
          moeda(fiscal.total) +
          '). Pela regra da casa, não se executa.'
      } else if (liquido <= 0) {
        veredito = 'reprovada'
        motivo = 'O resultado líquido em 36 meses não é positivo.'
      } else if (baseRepetida.length) {
        veredito = 'condicionada'
        motivo =
          'A base econômica ' +
          baseRepetida.join(', ') +
          ' já foi contada em outro item do plano: somar as duas inflaria o ganho.'
      } else {
        veredito = 'aprovada'
        motivo = 'Benefício fiscal em 36 meses supera o custo completo da mudança.'
      }
      if (veredito === 'aprovada')
        for (let i = 0; i < refsFiscais.length; i++)
          basesUsadas[String(propostasPorRef[refsFiscais[i]].chaveBase || refsFiscais[i])] = true

      const detalhe = []
      for (let i = 0; i < refsFiscais.length; i++) detalhe.push(propostasPorRef[refsFiscais[i]])
      const custosItem = []
      for (let i = 0; i < refsCusto.length; i++) custosItem.push(custosPorRef[refsCusto[i]])

      itens.push({
        sequencia: num(item.sequencia) === null ? ordem : item.sequencia,
        titulo: texto(item.titulo, 220),
        sintese: texto(item.sintese, 2400),
        justificativa: texto(item.justificativa, 1600),
        dependencias: texto(item.dependencias, 1200),
        risco: ['baixo', 'medio', 'alto', 'critico'].includes(item.risco)
          ? item.risco
          : 'indeterminado',
        refsFiscais: refsFiscais,
        refsCusto: refsCusto,
        economiaFiscal36: fiscal.total,
        custo36: custoTotal,
        liquido36: liquido,
        mesesAtivos: fiscal.meses,
        veredito: veredito,
        motivo: motivo,
        detalhe: detalhe,
        custos: custosItem,
      })
    }

    const naoRecomendado = []
    if (analise && Array.isArray(analise.naoRecomendado))
      for (let i = 0; i < Math.min(10, analise.naoRecomendado.length); i++) {
        const x = analise.naoRecomendado[i]
        if (x && texto(x.titulo, 200))
          naoRecomendado.push({ titulo: texto(x.titulo, 220), motivo: texto(x.motivo, 2000) })
      }

    const conflitos = []
    if (analise && Array.isArray(analise.conflitos))
      for (let i = 0; i < Math.min(10, analise.conflitos.length); i++) {
        const x = analise.conflitos[i]
        if (x && texto(x.tema, 200))
          conflitos.push({
            tema: texto(x.tema, 220),
            posicoes: texto(x.posicoes, 1600),
            decisao: texto(x.decisao, 1600),
          })
      }

    // Totais: só o aprovado entra no número firme. O resto fica declarado e fora da soma.
    let firme = 0
    let firmeCusto = 0
    let condicionado = 0
    let reprovado = 0
    let aprovados = 0
    let condicionados = 0
    let reprovados = 0
    for (let i = 0; i < itens.length; i++) {
      const x = itens[i]
      if (x.veredito === 'aprovada') {
        aprovados++
        firme += x.economiaFiscal36
        firmeCusto += x.custo36
      } else if (x.veredito === 'condicionada') {
        condicionados++
        condicionado += x.economiaFiscal36
      } else {
        reprovados++
        reprovado += x.economiaFiscal36
      }
    }

    const totais = {
      itens: itens.length,
      aprovados: aprovados,
      condicionados: condicionados,
      reprovados: reprovados,
      economiaAprovada36: arred(firme),
      custoAprovado36: arred(firmeCusto),
      liquidoAprovado36: arred(firme - firmeCusto),
      economiaCondicionada36: arred(condicionado),
      economiaReprovada36: arred(reprovado),
      moeda: 'BRL',
      janelaMeses: 36,
    }

    const plano = {
      resumo: texto(analise && analise.resumo, 4000),
      conflitos: conflitos,
      itens: itens,
      naoRecomendado: naoRecomendado,
      pendencias: listaTexto(analise && analise.pendencias, 500, 20),
      totais: totais,
      consolidadoEm: new Date().toISOString(),
      duracaoMs: Date.now() - inicio,
    }

    try {
      // Guarda o parecer do consolidador (com o filtro já aplicado) na mesma coleção dos demais.
      let registro = null
      try {
        registro = $app.findFirstRecordByFilter(
          'pt_mesa_pareceres',
          'execucao = {:exec} && papel = {:papel}',
          { exec: idExecucao, papel: 'consolidador' },
        )
      } catch (err) {
        registro = null
      }
      if (!registro) registro = new Record($app.findCollectionByNameOrId('pt_mesa_pareceres'))
      registro.set('execucao', idExecucao)
      registro.set('papel', 'consolidador')
      registro.set('estado', erroModelo ? 'erro' : 'concluido')
      registro.set('conteudo', plano)
      registro.set('bruto', bruto.slice(0, 59000))
      registro.set('erro', erroModelo)
      registro.set('duracao_ms', plano.duracaoMs)
      registro.set('modelo', 'pacioli-mesa-consolidador')
      $app.save(registro)

      exec.set('status', erroModelo ? 'erro' : 'consolidado')
      exec.set('resumo', plano.resumo)
      exec.set('totais', totais)
      exec.set('plano', { itens: itens, naoRecomendado: naoRecomendado, conflitos: conflitos })
      exec.set('avisos', avisos)
      exec.set('consolidado_em', new Date().toISOString())
      $app.save(exec)

      if (erroModelo)
        return e.json(502, {
          erro: 'Os três pareceres estão salvos, mas o consolidador não devolveu um plano válido. Repita a consolidação.',
          pareceres: pareceres.length,
        })
      return e.json(200, { execucao: idExecucao, plano: plano })
    } catch (err) {
      $app.logger().error('Mesa: falha ao gravar a consolidação', 'erro', String(err))
      return e.json(500, { erro: 'O plano foi consolidado, mas não pôde ser gravado.' })
    }
  },
  $apis.requireAuth('users'),
)
