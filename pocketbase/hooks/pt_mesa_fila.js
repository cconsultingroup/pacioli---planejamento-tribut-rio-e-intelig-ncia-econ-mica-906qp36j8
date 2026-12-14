// Mesa de agentes — WORKER da fila. Roda fora do request (cron a cada minuto), então não
// tem prazo de gateway: o especialista pode levar os 2 a 3 minutos que precisar.
// Pega UM pedido pendente por execução, para não empilhar chamadas de modelo em paralelo.
// Trata os três especialistas E o consolidador — e é aqui que o FILTRO ECONÔMICO roda.
cronAdd('pt_mesa_fila', '* * * * *', () => {
  const SLUGS = {
    tributario: 'pacioli-mesa-tributario',
    societario: 'pacioli-mesa-societario',
    negocios: 'pacioli-mesa-negocios',
    consolidador: 'pacioli-mesa-consolidador',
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
  const arred = (v) => Math.round(v * 100) / 100
  // Goja não garante toLocaleString: formata à mão para a mensagem do veredito.
  const moeda = (v) => {
    let s = String(Math.round(Math.abs(v)))
    let saida = ''
    while (s.length > 3) {
      saida = '.' + s.slice(-3) + saida
      s = s.slice(0, -3)
    }
    return 'R$ ' + s + saida
  }

  let pendentes = []
  try {
    pendentes = $app.findRecordsByFilter('pt_mesa_pareceres', 'estado = {:p}', 'created', 1, 0, {
      p: 'pendente',
    })
  } catch (err) {
    return
  }
  if (!pendentes || !pendentes.length) return

  const registro = pendentes[0]
  const papel = registro.getString('papel')
  if (!Object.prototype.hasOwnProperty.call(SLUGS, papel)) {
    registro.set('estado', 'erro')
    registro.set('erro', 'Papel desconhecido na fila.')
    $app.save(registro)
    return
  }

  const pedido = lerJson(registro, 'pedido', null)
  if (!pedido) {
    registro.set('estado', 'erro')
    registro.set('erro', 'O pedido enfileirado não pôde ser lido.')
    $app.save(registro)
    return
  }

  const t0 = Date.now()
  registro.set('estado', 'executando')
  registro.set('iniciado_em', new Date().toISOString())
  registro.set('tentativas', (registro.getInt('tentativas') || 0) + 1)
  $app.save(registro)

  let bruto = ''
  let conteudo = null
  let erroModelo = ''

  try {
    // user_id tem de ser um usuário REAL da coleção users: o runtime valida antes de
    // chamar o modelo (com um id inventado ele responde "user not found").
    let dono = String(pedido.solicitante || '')
    if (!dono) {
      try {
        const lista = $app.findRecordsByFilter('users', 'ativo != false', 'created', 1, 0)
        if (lista && lista.length) dono = lista[0].id
      } catch (err) {
        dono = ''
      }
    }
    if (!dono) throw new Error('Sem usuário válido para executar o parecer.')
    const r = $ai.agent(SLUGS[papel]).chat({
      user_id: dono,
      message: JSON.stringify(pedido),
    })
    bruto = String((r && r.content) || '')
    const limpo = bruto
      .trim()
      .replace(/^\x60{3}(?:json)?\s*/i, '')
      .replace(/\s*\x60{3}$/i, '')
    const analise = JSON.parse(limpo)

    if (papel === 'consolidador') {
      if (!analise || !Array.isArray(analise.plano))
        throw new Error('O consolidador não devolveu o plano.')
      conteudo = { papel: papel, analise: analise, em: new Date().toISOString() }
    } else {
      if (!analise || typeof analise !== 'object' || !Array.isArray(analise.propostas))
        throw new Error('O agente não devolveu a lista de propostas.')

      const minhas = Array.isArray(pedido.fontes) ? pedido.fontes : []
      const propostas = []
      for (let i = 0; i < Math.min(8, analise.propostas.length); i++) {
        const p = analise.propostas[i]
        if (!p || !texto(p.titulo, 200)) continue
        const meses = numero(p.mesesAteOperar)
        const idsFontes = []
        if (Array.isArray(p.fontes))
          for (let j = 0; j < p.fontes.length; j++) {
            const id = String(p.fontes[j])
            for (let k = 0; k < minhas.length; k++) if (minhas[k].id === id) idsFontes.push(id)
          }
        propostas.push({
          ref: texto(p.ref, 12) || papel.slice(0, 1).toUpperCase() + (i + 1),
          papel: papel,
          titulo: texto(p.titulo, 220),
          tese: texto(p.tese, 2400),
          baseLegal: texto(p.baseLegal, 2400),
          fontes: idsFontes,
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
        })
      }

      const custos = []
      if (Array.isArray(analise.custos))
        for (let i = 0; i < Math.min(40, analise.custos.length); i++) {
          const c = analise.custos[i]
          if (!c || !texto(c.descricao, 200)) continue
          custos.push({
            ref: texto(c.ref, 12) || 'C' + (i + 1),
            tipo: texto(c.tipo, 80),
            descricao: texto(c.descricao, 400),
            valor: numero(c.valor),
            valorAnual: numero(c.valorAnual),
            base: texto(c.base, 600),
            confianca: ['alta', 'media', 'baixa', 'hipotese'].includes(c.confianca)
              ? c.confianca
              : 'hipotese',
          })
        }

      const usadas = []
      for (let i = 0; i < minhas.length; i++)
        if (minhas[i].estado === 'consultada')
          usadas.push({ id: minhas[i].id, titulo: minhas[i].titulo, url: minhas[i].url })

      conteudo = {
        papel: papel,
        resumo: texto(analise.resumo, 2000),
        lacunas: listaTexto(analise.lacunas, 400, 12),
        propostas: propostas,
        custos: custos,
        fontesUsadas: usadas,
        duracaoMs: Date.now() - t0,
        em: new Date().toISOString(),
      }
    }
  } catch (err) {
    erroModelo = String((err && err.message) || err).slice(0, 900)
    $app.logger().warn('Mesa: parecer falhou', 'papel', papel, 'erro', erroModelo)
  }

  try {
    registro.set('estado', conteudo ? 'concluido' : 'erro')
    registro.set('conteudo', conteudo || {})
    registro.set('bruto', bruto.slice(0, 59000))
    registro.set('erro', erroModelo)
    registro.set('duracao_ms', Date.now() - t0)
    registro.set('modelo', SLUGS[papel])
    registro.set('terminado_em', new Date().toISOString())
    registro.set('pedido', null)
    $app.save(registro)
  } catch (err) {
    $app.logger().error('Mesa: falha ao gravar o parecer da fila', 'erro', String(err))
    return
  }

  // ---------------------------------------------------------------- FILTRO
  // Só quando o consolidador termina: ele monta o plano, este código decide o que passa.
  if (papel !== 'consolidador' || !conteudo) return

  try {
    let exec
    try {
      exec = $app.findRecordById('pt_mesa_execucoes', registro.getString('execucao'))
    } catch (err) {
      return
    }
    const idExecucao = exec.id
    const analise = conteudo.analise || {}
    const avisos = lerJson(exec, 'avisos', [])

    // Índice dos refs: o consolidador só pode citar o que existe.
    const propostasPorRef = {}
    const custosPorRef = {}
    const papeis = ['tributario', 'societario', 'negocios']
    for (let i = 0; i < papeis.length; i++) {
      try {
        const lista = $app.findRecordsByFilter(
          'pt_mesa_pareceres',
          'execucao = {:exec}',
          'created',
          20,
          0,
          { exec: idExecucao },
        )
        let achou = null
        for (let j = 0; j < (lista || []).length; j++)
          if (lista[j].getString('papel') === papeis[i]) achou = lista[j]
        if (!achou) continue
        const c = lerJson(achou, 'conteudo', {})
        const props = (c && c.propostas) || []
        for (let j = 0; j < props.length; j++) propostasPorRef[String(props[j].ref)] = props[j]
        const cs = (c && c.custos) || []
        for (let j = 0; j < cs.length; j++) custosPorRef[String(cs[j].ref)] = cs[j]
      } catch (err) {
        // papel faltante: o plano já vai sair condicionado
      }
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
        const econ = numero(p.economiaFiscalAnual)
        const espera = numero(p.mesesAteOperar)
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
        const unico = numero(c.valor)
        const anual = numero(c.valorAnual)
        if (unico === null && anual === null) {
          incompleto = true
          continue
        }
        total += (unico || 0) + ((anual || 0) * mesesAtivos) / 12
      }
      return { total: arred(total), incompleto: incompleto }
    }

    const itens = []
    const basesUsadas = {}
    let ordem = 0
    const listaPlano = Array.isArray(analise.plano) ? analise.plano.slice(0, 10) : []
    for (let k = 0; k < listaPlano.length; k++) {
      const item = listaPlano[k]
      if (!item || !texto(item.titulo, 200)) continue
      ordem++
      const refsFiscais = []
      if (Array.isArray(item.refsFiscais))
        for (let i = 0; i < item.refsFiscais.length; i++) {
          const x = String(item.refsFiscais[i])
          if (propostasPorRef[x]) refsFiscais.push(x)
        }
      const refsCusto = []
      if (Array.isArray(item.refsCusto))
        for (let i = 0; i < item.refsCusto.length; i++) {
          const x = String(item.refsCusto[i])
          if (custosPorRef[x]) refsCusto.push(x)
        }

      const fiscal = calcularFiscal(refsFiscais)
      const custo = calcularCusto(refsCusto, fiscal.meses)

      // Custo declarado na própria proposta serve de piso quando o catálogo veio vazio.
      let custoPropostas = 0
      let custoPropostaIncompleto = false
      for (let i = 0; i < refsFiscais.length; i++) {
        const p = propostasPorRef[refsFiscais[i]]
        const imp = numero(p.custoImplantacao)
        const anu = numero(p.custoAnual)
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
        sequencia: numero(item.sequencia) === null ? ordem : item.sequencia,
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
    if (Array.isArray(analise.naoRecomendado))
      for (let i = 0; i < Math.min(10, analise.naoRecomendado.length); i++) {
        const x = analise.naoRecomendado[i]
        if (x && texto(x.titulo, 200))
          naoRecomendado.push({ titulo: texto(x.titulo, 220), motivo: texto(x.motivo, 2000) })
      }

    const conflitos = []
    if (Array.isArray(analise.conflitos))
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
      resumo: texto(analise.resumo, 4000),
      conflitos: conflitos,
      itens: itens,
      naoRecomendado: naoRecomendado,
      pendencias: listaTexto(analise.pendencias, 500, 20),
      totais: totais,
      consolidadoEm: new Date().toISOString(),
    }

    // O parecer do consolidador passa a carregar o plano já filtrado.
    registro.set('conteudo', plano)
    $app.save(registro)

    exec.set('status', 'consolidado')
    exec.set('resumo', plano.resumo)
    exec.set('totais', totais)
    exec.set('plano', { itens: itens, naoRecomendado: naoRecomendado, conflitos: conflitos })
    exec.set('avisos', avisos)
    exec.set('consolidado_em', new Date().toISOString())
    $app.save(exec)
    $app.logger().info('Mesa: plano consolidado e filtrado', 'itens', itens.length)
  } catch (err) {
    $app.logger().error('Mesa: falha no filtro econômico', 'erro', String(err))
    try {
      registro.set(
        'erro',
        'O parecer veio, mas o filtro econômico falhou: ' + String(err).slice(0, 400),
      )
      $app.save(registro)
    } catch (e2) {
      // nada mais a fazer
    }
  }
})
