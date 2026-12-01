// POST /backend/v1/stg/simular — motor determinístico do Pacioli Strategic.
// Só calcula o que foi informado. NÃO grava no Pacioli, não emite declaração,
// não pede arquivo à Receita e não dispara consulta cobrada.
// TRAVA: com stg_config.modo = 'congelado' responde 423 e não calcula nada.
// Todo o código vive DENTRO do callback: o JSVM do PocketBase não enxerga
// declaração de topo em tempo de execução.
routerAdd(
  'POST',
  '/backend/v1/stg/simular',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })

    // ---- TRAVA (fail-closed: sem configuração legível, não calcula) ----
    var modo = 'congelado'
    var motivoTrava = 'configuração ausente'
    try {
      var cfg = $app.findFirstRecordByData('stg_config', 'chave', 'pacioli_strategic')
      modo = cfg.getString('modo') || 'ativo'
      motivoTrava = cfg.getString('motivo') || 'sem motivo registrado'
    } catch (err) {
      modo = 'congelado'
    }
    if (modo !== 'ativo')
      return e.json(423, {
        erro:
          'Pacioli Strategic congelado: a trava está ligada (' +
          motivoTrava +
          '). Nada é calculado nem gravado enquanto estiver congelado.',
        modo: modo,
      })

    var b = {}
    try {
      b = e.requestInfo().body || {}
    } catch (err) {
      b = {}
    }
    if (!b || !b.perfil) return e.json(422, { erro: 'Envie o perfil da empresa (campo "perfil").' })

    // -------------------------------------------------------------------------
    // MOTOR DETERMINÍSTICO — aritmética reproduzível. Falta de dado vira LACUNA
    // declarada, nunca estimativa silenciosa.
    // -------------------------------------------------------------------------
    var STG_ANEXOS = {
      I: [
        [180000, 0.04, 0],
        [360000, 0.073, 5940],
        [720000, 0.095, 13860],
        [1800000, 0.107, 22500],
        [3600000, 0.143, 87300],
        [4800000, 0.19, 378000],
      ],
      II: [
        [180000, 0.045, 0],
        [360000, 0.078, 5940],
        [720000, 0.1, 13860],
        [1800000, 0.112, 22500],
        [3600000, 0.147, 85500],
        [4800000, 0.3, 720000],
      ],
      III: [
        [180000, 0.06, 0],
        [360000, 0.112, 9360],
        [720000, 0.135, 17640],
        [1800000, 0.16, 35640],
        [3600000, 0.21, 125640],
        [4800000, 0.33, 648000],
      ],
      IV: [
        [180000, 0.045, 0],
        [360000, 0.09, 8100],
        [720000, 0.102, 12420],
        [1800000, 0.14, 39780],
        [3600000, 0.22, 183780],
        [4800000, 0.33, 828000],
      ],
      V: [
        [180000, 0.155, 0],
        [360000, 0.18, 4500],
        [720000, 0.195, 9900],
        [1800000, 0.205, 17100],
        [3600000, 0.23, 62100],
        [4800000, 0.305, 540000],
      ],
    }
    var STG_PRESUNCOES = {
      geral: { nome: 'Comércio e indústria', irpj: 0.08, csll: 0.12 },
      servicos: { nome: 'Serviços em geral', irpj: 0.32, csll: 0.32 },
      hospitalar: { nome: 'Serviços hospitalares', irpj: 0.08, csll: 0.12 },
      'transporte-carga': { nome: 'Transporte de cargas', irpj: 0.08, csll: 0.12 },
      'transporte-passageiros': { nome: 'Transporte de passageiros', irpj: 0.16, csll: 0.12 },
      combustiveis: { nome: 'Revenda de combustíveis', irpj: 0.016, csll: 0.12 },
    }
    var STG_ADICIONAL = 240000
    var STG_LIMITE_LC224 = 5000000

    function stgN(v) {
      if (typeof v === 'number' && isFinite(v)) return v
      if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) return Number(v)
      return 0
    }
    function stgTem(v) {
      if (v === null || v === undefined || v === '') return false
      if (typeof v === 'number') return isFinite(v) && v !== 0
      return true
    }
    function stgR2(v) {
      return Math.round((isFinite(v) ? v : 0) * 100) / 100
    }
    function stgPc(v) {
      return (Math.round(v * 10000) / 100).toString().replace('.', ',') + '%'
    }
    function stgAliqSimples(anexo, rbt12) {
      var faixas = STG_ANEXOS[anexo]
      if (!faixas || rbt12 <= 0) return null
      for (var i = 0; i < faixas.length; i++) {
        if (rbt12 <= faixas[i][0]) {
          var f = faixas[i]
          return {
            nominal: f[1],
            deduzir: f[2],
            efetiva: (rbt12 * f[1] - f[2]) / rbt12,
            faixa: i + 1,
          }
        }
      }
      return null
    }
    function stgIrpjCsll(baseIrpj, baseCsll) {
      var b1 = Math.max(baseIrpj, 0)
      var irpj = b1 * 0.15 + Math.max(b1 - STG_ADICIONAL, 0) * 0.1
      var csll = Math.max(baseCsll, 0) * 0.09
      return { irpj: stgR2(irpj), csll: stgR2(csll) }
    }

    // Carga de um regime: tributos, total e a memória de cada número.
    function stgRegime(regime, p, opc) {
      opc = opc || {}
      var receita = stgN(p.receitaAnual)
      var folha = stgN(p.folhaAnual)
      var encargo = (stgTem(opc.encargo) ? stgN(opc.encargo) : stgN(p.encargoPatronal)) / 100
      var compras = stgN(p.comprasCreditaveis)
      var t = {}
      var memoria = []
      var cobertura = { icmsIss: false, folha: false, federal: true }
      if (regime === 'simples') {
        var anexo = opc.anexo || p.anexoSimples || 'I'
        var a = stgAliqSimples(anexo, receita)
        if (!a) {
          return {
            disponivel: false,
            motivo:
              'Receita anual de R$ ' +
              receita.toFixed(2) +
              ' fora do limite do Simples (R$ 4.800.000,00) ou não informada.',
            tributos: {},
            total: 0,
            memoria: memoria,
            cobertura: cobertura,
          }
        }
        t.DAS = stgR2(receita * a.efetiva)
        memoria.push({
          etapa: 'DAS — Anexo ' + anexo + ', faixa ' + a.faixa,
          formula:
            '(R$ ' +
            receita.toFixed(2) +
            ' × ' +
            stgPc(a.nominal) +
            ' − R$ ' +
            a.deduzir.toFixed(2) +
            ') ÷ R$ ' +
            receita.toFixed(2) +
            ' = ' +
            stgPc(a.efetiva) +
            ' efetiva × receita',
          valor: t.DAS,
        })
        if (anexo === 'IV') {
          t.INSS = stgR2(folha * encargo)
          cobertura.folha = stgTem(p.folhaAnual) && encargo > 0
          memoria.push({
            etapa: 'CPP fora do DAS (Anexo IV)',
            formula: 'R$ ' + folha.toFixed(2) + ' × ' + stgPc(encargo),
            valor: t.INSS,
          })
        } else {
          memoria.push({
            etapa: 'CPP',
            formula: 'Embutida no DAS (Anexos I, II, III e V)',
            valor: 0,
          })
          cobertura.folha = true
        }
        cobertura.icmsIss = true
        return {
          disponivel: true,
          tributos: t,
          total: stgR2((t.DAS || 0) + (t.INSS || 0)),
          memoria: memoria,
          cobertura: cobertura,
        }
      }
      var presuncao = opc.presuncao || (p.atividade === 'servicos' ? 'servicos' : 'geral')
      if (regime === 'presumido') {
        var pr = STG_PRESUNCOES[presuncao] || STG_PRESUNCOES.geral
        var ate = Math.min(receita, STG_LIMITE_LC224)
        var exc = Math.max(receita - STG_LIMITE_LC224, 0)
        var baseIr = ate * pr.irpj + exc * pr.irpj * 1.1
        var baseCs = ate * pr.csll + exc * pr.csll * 1.1
        var x = stgIrpjCsll(baseIr, baseCs)
        t.IRPJ = x.irpj
        t.CSLL = x.csll
        t.PIS = stgR2(receita * 0.0065)
        t.COFINS = stgR2(receita * 0.03)
        memoria.push({
          etapa: 'Base presumida IRPJ (' + pr.nome + ')',
          formula:
            exc > 0
              ? 'R$ ' +
                ate.toFixed(2) +
                ' × ' +
                stgPc(pr.irpj) +
                ' + R$ ' +
                exc.toFixed(2) +
                ' × ' +
                stgPc(pr.irpj * 1.1) +
                ' (LC 224/2025)'
              : 'R$ ' + receita.toFixed(2) + ' × ' + stgPc(pr.irpj),
          valor: stgR2(baseIr),
        })
        memoria.push({
          etapa: 'IRPJ',
          formula: '15% × base + 10% sobre o que exceder R$ 240.000,00',
          valor: t.IRPJ,
        })
        memoria.push({
          etapa: 'Base presumida CSLL',
          formula: 'R$ ' + receita.toFixed(2) + ' × ' + stgPc(pr.csll),
          valor: stgR2(baseCs),
        })
        memoria.push({ etapa: 'CSLL', formula: '9% × base', valor: t.CSLL })
        memoria.push({
          etapa: 'PIS/COFINS cumulativos',
          formula: 'R$ ' + receita.toFixed(2) + ' × (0,65% + 3%)',
          valor: stgR2(t.PIS + t.COFINS),
        })
      } else {
        var lucroInformado = stgTem(p.lucroContabil)
        var margem = stgTem(p.margemLucro) ? stgN(p.margemLucro) / 100 : 0
        var lucro = lucroInformado ? stgN(p.lucroContabil) : stgR2(receita * margem)
        var x2 = stgIrpjCsll(lucro, lucro)
        t.IRPJ = x2.irpj
        t.CSLL = x2.csll
        var baseCredito = compras + stgN(p.energiaAnual) + stgN(p.fretesAnual)
        t.PIS = stgR2(Math.max(receita - baseCredito, 0) * 0.0165)
        t.COFINS = stgR2(Math.max(receita - baseCredito, 0) * 0.076)
        memoria.push({
          etapa:
            'Lucro Real (' +
            (regime === 'real-trimestral' ? 'apuração trimestral' : 'apuração anual') +
            ')',
          formula: lucroInformado
            ? 'Lucro contábil informado: R$ ' +
              lucro.toFixed(2) +
              ' (ajustes do e-Lalur a confirmar)'
            : 'Receita × margem informada ' + stgPc(margem) + ' = R$ ' + lucro.toFixed(2),
          valor: lucro,
        })
        memoria.push({
          etapa: 'IRPJ',
          formula: '15% × lucro + 10% sobre o que exceder R$ 240.000,00',
          valor: t.IRPJ,
        })
        memoria.push({ etapa: 'CSLL', formula: '9% × lucro', valor: t.CSLL })
        memoria.push({
          etapa: 'PIS/COFINS não cumulativos',
          formula:
            '(R$ ' +
            receita.toFixed(2) +
            ' − créditos R$ ' +
            baseCredito.toFixed(2) +
            ') × (1,65% + 7,6%)',
          valor: stgR2(t.PIS + t.COFINS),
        })
        if (!lucroInformado)
          memoria.push({
            etapa: 'Atenção',
            formula:
              'Lucro não informado: o motor usou a margem declarada. Informar o lucro contábil apura com precisão.',
            valor: null,
          })
      }
      t.INSS = stgR2(folha * encargo)
      cobertura.folha = stgTem(p.folhaAnual) && encargo > 0
      memoria.push({
        etapa: 'Contribuição patronal (CPP/RAT/terceiros)',
        formula: 'R$ ' + folha.toFixed(2) + ' × ' + stgPc(encargo),
        valor: t.INSS,
      })
      // ICMS e ISS são iguais em Presumido e Real: entram no total só quando o perfil permite estimar.
      var aliqIcms = stgN(p.aliquotaIcms)
      var aliqIss = stgN(p.aliquotaIss)
      var receitaServ = stgTem(p.receitaServicos) ? stgN(p.receitaServicos) : 0
      var receitaMerc = Math.max(receita - receitaServ, 0)
      if (aliqIcms > 0 && receitaMerc > 0) {
        t.ICMS = stgR2(Math.max(receitaMerc * (aliqIcms / 100) - compras * (aliqIcms / 100), 0))
        memoria.push({
          etapa: 'ICMS estimado',
          formula:
            'R$ ' +
            receitaMerc.toFixed(2) +
            ' × ' +
            stgPc(aliqIcms / 100) +
            ' − crédito de entradas R$ ' +
            compras.toFixed(2) +
            ' × ' +
            stgPc(aliqIcms / 100),
          valor: t.ICMS,
        })
        cobertura.icmsIss = true
      }
      if (aliqIss > 0 && receitaServ > 0) {
        t.ISS = stgR2(receitaServ * (aliqIss / 100))
        memoria.push({
          etapa: 'ISS estimado',
          formula: 'R$ ' + receitaServ.toFixed(2) + ' × ' + stgPc(aliqIss / 100),
          valor: t.ISS,
        })
        cobertura.icmsIss = true
      }
      var total = 0
      for (var k in t) if (Object.prototype.hasOwnProperty.call(t, k)) total += stgN(t[k])
      return {
        disponivel: true,
        tributos: t,
        total: stgR2(total),
        memoria: memoria,
        cobertura: cobertura,
      }
    }

    // Oportunidade no formato obrigatório da seção 11 do documento.
    function stgOp(o) {
      var economia = stgR2(stgN(o.economia))
      var inv = stgR2(stgN(o.investimento))
      var custos = stgR2(stgN(o.custos))
      var outros = stgR2(stgN(o.outros))
      return {
        nome: o.nome,
        tributo: o.tributo,
        horizonte: o.horizonte,
        tipo: o.tipo,
        situacaoAtual: o.situacaoAtual || '',
        estrategia: o.estrategia || '',
        fundamento: o.fundamento || '',
        fonte: o.fonte || '',
        fonteUrl: o.fonteUrl || '',
        fonteVigencia: o.fonteVigencia || 'a conferir',
        requisitos: o.requisitos || '',
        documentos: o.documentos || '',
        periodo: o.periodo || '',
        memoria: o.memoria || '',
        economia: economia,
        investimento: inv,
        custos: custos,
        outros: outros,
        ganhoLiquido: stgR2(economia - inv - custos - outros),
        riscoJuridico: o.riscoJuridico || 'medio',
        riscoOperacional: o.riscoOperacional || 'medio',
        confianca: o.confianca || 'media',
        pendencias: o.pendencias || '',
        prazo: o.prazo || '',
        chaveBase: o.chaveBase || o.nome,
        classe: o.classe || 'potencial',
      }
    }

    function stgSimular(entrada) {
      var p = entrada.perfil || {}
      var pp = entrada.premissas || {}
      var prem = {
        cbsRef: stgTem(pp.cbsRef) ? stgN(pp.cbsRef) : 8.8,
        ibsRef: stgTem(pp.ibsRef) ? stgN(pp.ibsRef) : 17.7,
        crescimento: stgN(pp.crescimento),
        tma: stgTem(pp.tma) ? stgN(pp.tma) : 12,
        impostoSeletivo: stgN(pp.impostoSeletivo),
      }
      var receita = stgN(p.receitaAnual)
      var lacunas = []
      var avisos = []
      if (!receita)
        lacunas.push({
          campo: 'receitaAnual',
          porque: 'Sem receita não há regime, crédito proporcional nem transição.',
          pedir: 'Faturamento dos últimos 12 meses (ECD/ECF ou DRE).',
        })
      if (!stgTem(p.folhaAnual))
        lacunas.push({
          campo: 'folhaAnual',
          porque: 'A folha decide a contribuição patronal e a comparação Simples × Presumido.',
          pedir: 'Folha + pró-labore + encargos do exercício (eSocial/EFD-Reinf).',
        })
      if (!stgTem(p.lucroContabil) && !stgTem(p.margemLucro))
        lacunas.push({
          campo: 'lucroContabil',
          porque: 'O Lucro Real depende do lucro real, não da presunção.',
          pedir: 'Lucro antes de IRPJ/CSLL (ECD/ECF ou balancete).',
        })
      if (!stgTem(p.comprasCreditaveis))
        lacunas.push({
          campo: 'comprasCreditaveis',
          porque: 'É a base do crédito de PIS/COFINS não cumulativo e do ICMS de entrada.',
          pedir: 'Aquisições com direito a crédito (EFD-Contribuições).',
        })
      if (!stgTem(p.aliquotaIcms))
        avisos.push({
          campo: 'aliquotaIcms',
          texto:
            'Alíquota interna de ICMS não informada: ICMS ficou fora da comparação de regimes.',
        })
      if (!stgTem(p.encargoPatronal))
        avisos.push({
          campo: 'encargoPatronal',
          texto: 'Encargo patronal não informado: CPP não entrou em nenhum regime.',
        })

      var regimeAtual = p.regimeAtual || 'presumido'
      var candidatos = []
      var letras = ['I', 'II', 'III', 'IV', 'V']
      for (var ia = 0; ia < 5; ia++) {
        candidatos.push({
          rotulo: 'Simples Nacional — Anexo ' + letras[ia],
          regime: 'simples-' + letras[ia],
          r: stgRegime('simples', p, { anexo: letras[ia] }),
          nota: '',
        })
      }
      candidatos.push({
        rotulo: 'Lucro Presumido',
        regime: 'presumido',
        r: stgRegime('presumido', p, {
          presuncao: p.atividade === 'servicos' ? 'servicos' : 'geral',
        }),
        nota: '',
      })
      candidatos.push({
        rotulo: 'Lucro Real — anual',
        regime: 'real-anual',
        r: stgRegime('real-anual', p, {}),
        nota: '',
      })
      candidatos.push({
        rotulo: 'Lucro Real — trimestral',
        regime: 'real-trimestral',
        r: stgRegime('real-trimestral', p, {}),
        nota: 'Mesma carga anual; muda o momento do recolhimento e a base do adicional a cada trimestre.',
      })

      var comparaveis = []
      for (var i = 0; i < candidatos.length; i++) {
        var c = candidatos[i]
        if (c.r.disponivel)
          comparaveis.push({
            rotulo: c.rotulo,
            regime: c.regime,
            total: c.r.total,
            tributos: c.r.tributos,
            cobertura: c.r.cobertura,
            memoria: c.r.memoria,
            nota: c.nota,
          })
      }
      var atualT = null
      for (var j = 0; j < comparaveis.length; j++)
        if (comparaveis[j].regime === regimeAtual) atualT = comparaveis[j]
      var melhor = null
      for (var m = 0; m < comparaveis.length; m++)
        if (!melhor || comparaveis[m].total < melhor.total) melhor = comparaveis[m]
      var economiaRegime =
        atualT && melhor && melhor.total < atualT.total ? stgR2(atualT.total - melhor.total) : 0

      var oportunidades = []
      var compras = stgN(p.comprasCreditaveis)
      var energia = stgN(p.energiaAnual)
      var fretes = stgN(p.fretesAnual)
      var insumos = stgN(p.insumosAnuais)
      var imobilizado = stgN(p.imobilizadoCompras)
      var aliqIcms = stgN(p.aliquotaIcms)
      var aliqIss = stgN(p.aliquotaIss)
      var receitaServ = stgN(p.receitaServicos)
      var noReal = regimeAtual === 'real-anual' || regimeAtual === 'real-trimestral'

      if (insumos > 0) {
        oportunidades.push(
          stgOp({
            nome: 'PIS/COFINS sobre insumos da operação (produtos de limpeza, EPIs, uniformes)',
            tributo: 'PIS',
            horizonte: 'passado',
            tipo: 'credito_historico',
            situacaoAtual: noReal
              ? 'Regime não cumulativo: o crédito existe e pode estar subaproveitado por classificação.'
              : 'Regime cumulativo: sem crédito desta natureza hoje.',
            estrategia:
              'Reclassificar como insumos os itens usados diretamente na prestação do serviço e apropriar 9,25% sobre a aquisição.',
            fundamento:
              'Lei 10.637/2002, art. 3º, II; Lei 10.833/2003, art. 3º, II; STJ REsp 1.221.170/PR (Tema 779).',
            fonte: 'Planalto — Lei 10.833/2003',
            fonteUrl: 'https://www.planalto.gov.br/ccivil_03/leis/2003/l10.833.htm',
            requisitos:
              'Despesa necessária e relevante à atividade; escrituração em EFD-Contribuições; nota idônea; não revenda.',
            documentos:
              'EFD-Contribuições do período, XML das notas de aquisição, contratos de prestação.',
            periodo: 'Últimos 5 anos (CTN, art. 168)',
            memoria:
              'Base elegível R$ ' +
              insumos.toFixed(2) +
              ' × (1,65% + 7,60%) = R$ ' +
              stgR2(insumos * 0.0925).toFixed(2) +
              ' por ano.',
            economia: stgR2(insumos * 0.0925),
            riscoJuridico: 'medio',
            riscoOperacional: 'baixo',
            confianca: 'media',
            pendencias: 'Confirmar que os itens não foram apropriados em outro código de crédito.',
            chaveBase: 'insumos',
            classe: noReal ? 'disponivel' : 'controversa',
          }),
        )
      }
      if (energia > 0) {
        oportunidades.push(
          stgOp({
            nome: 'PIS/COFINS sobre energia elétrica da operação',
            tributo: 'PIS',
            horizonte: 'passado',
            tipo: 'credito_historico',
            situacaoAtual: noReal
              ? 'Crédito admitido no não cumulativo.'
              : 'Cumulativo: sem crédito.',
            estrategia: 'Apropriar 9,25% sobre a energia das unidades consumidoras da atividade.',
            fundamento: 'Lei 10.637/2002, art. 3º, III; Lei 10.833/2003, art. 3º, III.',
            fonte: 'Planalto — Lei 10.637/2002',
            fonteUrl: 'https://www.planalto.gov.br/ccivil_03/leis/2002/l10637.htm',
            requisitos:
              'Energia consumida no estabelecimento; separar consumo administrativo quando houver rateio.',
            documentos: 'Faturas de energia, EFD-Contribuições.',
            periodo: 'Últimos 5 anos',
            memoria:
              'R$ ' +
              energia.toFixed(2) +
              ' × 9,25% = R$ ' +
              stgR2(energia * 0.0925).toFixed(2) +
              ' por ano.',
            economia: stgR2(energia * 0.0925),
            riscoJuridico: 'baixo',
            riscoOperacional: 'baixo',
            confianca: 'alta',
            chaveBase: 'energia',
            classe: noReal ? 'disponivel' : 'controversa',
          }),
        )
      }
      if (fretes > 0) {
        oportunidades.push(
          stgOp({
            nome: 'PIS/COFINS sobre fretes na aquisição de bens e insumos',
            tributo: 'COFINS',
            horizonte: 'passado',
            tipo: 'credito_historico',
            situacaoAtual: noReal
              ? 'Crédito admitido sobre frete na aquisição.'
              : 'Cumulativo: sem crédito.',
            estrategia: 'Destacar e apropriar o crédito do frete pago na compra de insumos.',
            fundamento: 'Lei 10.833/2003, art. 3º, IX.',
            fonte: 'Planalto — Lei 10.833/2003',
            fonteUrl: 'https://www.planalto.gov.br/ccivil_03/leis/2003/l10.833.htm',
            requisitos: 'Frete vinculado à aquisição; CT-e idôneo.',
            documentos: 'CT-e, EFD-Contribuições, contratos de transporte.',
            periodo: 'Últimos 5 anos',
            memoria:
              'R$ ' +
              fretes.toFixed(2) +
              ' × 9,25% = R$ ' +
              stgR2(fretes * 0.0925).toFixed(2) +
              ' por ano.',
            economia: stgR2(fretes * 0.0925),
            riscoJuridico: 'baixo',
            confianca: 'alta',
            chaveBase: 'fretes',
            classe: noReal ? 'disponivel' : 'controversa',
          }),
        )
      }
      if (aliqIcms > 0 && imobilizado > 0) {
        oportunidades.push(
          stgOp({
            nome: 'ICMS sobre ativo imobilizado (CIAP — 1/48 por mês)',
            tributo: 'ICMS',
            horizonte: 'presente',
            tipo: 'economia_recorrente',
            situacaoAtual: 'Crédito apropriado em 48 parcelas; conferir se todas foram lançadas.',
            estrategia: 'Escriturar o CIAP e apropriar a parcela mensal do bem usado na operação.',
            fundamento: 'LC 87/1996, art. 20, § 5º (crédito do ativo permanente em 1/48).',
            fonte: 'Planalto — LC 87/1996',
            fonteUrl: 'https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp87.htm',
            requisitos: 'Bem efetivamente usado na atividade; nota de aquisição; CIAP escriturado.',
            documentos: 'Notas de aquisição, CIAP, EFD-ICMS/IPI.',
            periodo: 'Mensal, 48 meses por bem',
            memoria:
              'R$ ' +
              imobilizado.toFixed(2) +
              ' × ' +
              stgPc(aliqIcms / 100) +
              ' ÷ 48 = R$ ' +
              stgR2((imobilizado * (aliqIcms / 100)) / 48).toFixed(2) +
              '/mês.',
            economia: stgR2(imobilizado * (aliqIcms / 100)),
            riscoJuridico: 'baixo',
            confianca: 'media',
            chaveBase: 'ciap',
            pendencias:
              'Confirmar se o crédito já está apropriado — se sim, é conferência, não crédito novo.',
            classe: 'disponivel',
          }),
        )
      }
      var prejuizo = stgN(p.prejuizoFiscal)
      var baseNegCsll = stgN(p.baseNegativaCsll)
      if (prejuizo > 0 || baseNegCsll > 0) {
        var potIr = stgR2(Math.min(prejuizo * 0.25, receita * 0.3 * 0.25))
        var potCs = stgR2(Math.min(baseNegCsll * 0.09, receita * 0.3 * 0.09))
        oportunidades.push(
          stgOp({
            nome: 'Compensação de prejuízo fiscal e base negativa de CSLL',
            tributo: 'IRPJ',
            horizonte: 'presente',
            tipo: 'economia_recorrente',
            situacaoAtual: 'Saldo em estoque, sem prescrição, limitado a 30% do lucro do período.',
            estrategia: 'Compensar o saldo na apuração do Lucro Real, dentro do limite legal.',
            fundamento: 'Lei 9.065/1995, art. 15 (limite de 30%); IN RFB 1.700/2017.',
            fonte: 'Planalto — Lei 9.065/1995',
            fonteUrl: 'https://www.planalto.gov.br/ccivil_03/leis/l9065.htm',
            requisitos:
              'Lucro real no período; controle no e-Lalur; sem evento societário que quebre o direito.',
            documentos: 'e-Lalur, ECF dos anos de formação, ECD.',
            periodo: 'Até consumir o saldo',
            memoria:
              'Prejuízo R$ ' +
              prejuizo.toFixed(2) +
              ' × 25% (limitado a 30% do lucro) = R$ ' +
              potIr.toFixed(2) +
              '; base negativa CSLL R$ ' +
              baseNegCsll.toFixed(2) +
              ' × 9% = R$ ' +
              potCs.toFixed(2) +
              '.',
            economia: stgR2(potIr + potCs),
            riscoJuridico: 'baixo',
            confianca: 'alta',
            chaveBase: 'prejuizo',
            pendencias: 'Confirmar saldo após a última ECF.',
            classe: 'disponivel',
          }),
        )
      }
      var retPisCofins = stgN(p.retencoesPisCofins)
      if (retPisCofins > 0) {
        oportunidades.push(
          stgOp({
            nome: 'Retenções de PIS/COFINS/CSLL não compensadas',
            tributo: 'PIS',
            horizonte: 'passado',
            tipo: 'credito_historico',
            situacaoAtual: 'Retenção sofrida em pagamentos a PJ, dedutível na apuração.',
            estrategia: 'Conferir as retenções destacadas e compensar o que não foi usado.',
            fundamento: 'Lei 10.833/2003, art. 30; IN RFB 1.234/2012.',
            fonte: 'Planalto — Lei 10.833/2003',
            fonteUrl: 'https://www.planalto.gov.br/ccivil_03/leis/2003/l10.833.htm',
            requisitos: 'Comprovação da retenção; não compensação anterior.',
            documentos: 'Notas de serviço, comprovantes de retenção, DCTFWeb, PER/DCOMP.',
            periodo: 'Últimos 5 anos',
            memoria: 'Retenções declaradas R$ ' + retPisCofins.toFixed(2) + ' (100% potencial).',
            economia: retPisCofins,
            riscoJuridico: 'baixo',
            confianca: 'media',
            chaveBase: 'retencoes',
            pendencias: 'Checar o que já foi compensado em PER/DCOMP.',
            classe: 'disponivel',
          }),
        )
      }
      if (aliqIss > 5 && receitaServ > 0) {
        oportunidades.push(
          stgOp({
            nome: 'ISS acima da alíquota máxima legal',
            tributo: 'ISS',
            horizonte: 'passado',
            tipo: 'credito_historico',
            situacaoAtual:
              'Alíquota informada de ' + stgPc(aliqIss / 100) + ' contra o teto de 5%.',
            estrategia:
              'Restituir o excedente recolhido, se a lei municipal não autorizar a alíquota.',
            fundamento: 'LC 116/2003, art. 8º, II (alíquota máxima de 5%).',
            fonte: 'Planalto — LC 116/2003',
            fonteUrl: 'https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp116.htm',
            requisitos: 'Lei municipal confirmando a alíquota aplicada; guias de recolhimento.',
            documentos: 'Lei municipal do ISS, guias, notas de serviço.',
            periodo: 'Últimos 5 anos',
            memoria:
              'R$ ' +
              receitaServ.toFixed(2) +
              ' × (' +
              stgPc(aliqIss / 100) +
              ' − 5%) = R$ ' +
              stgR2(receitaServ * ((aliqIss - 5) / 100)).toFixed(2) +
              '/ano.',
            economia: stgR2(receitaServ * ((aliqIss - 5) / 100)),
            riscoJuridico: 'medio',
            confianca: 'baixa',
            chaveBase: 'iss',
            pendencias: 'Confirmar a alíquota efetiva praticada no município.',
            classe: 'controversa',
          }),
        )
      }

      // ---- Reforma Tributária 2026–2033 (premissas explícitas)
      // CBS/IBS incidem sobre a receita MENOS os créditos da cadeia: ignorar o crédito
      // superestima a reforma. Em 2026 é destacado e compensado, não custo adicional.
      var refConsumo = prem.cbsRef + prem.ibsRef
      var baseCreditoReforma = compras + energia + fretes + Math.max(insumos - compras, 0)
      var baseIbsCbs = Math.max(receita - baseCreditoReforma, 0)
      var pisCofinsHoje = noReal
        ? Math.max(receita - compras - energia - fretes, 0) * 0.0925
        : receita * 0.0365
      var consumoHoje = stgR2(
        pisCofinsHoje +
          (aliqIcms / 100) * Math.max(receita - receitaServ, 0) +
          (aliqIss / 100) * receitaServ,
      )
      var transicao = [
        {
          ano: 2026,
          cbs: 0.9,
          ibs: 0.1,
          pisCofins: 1,
          icmsIss: 1,
          compensavel: true,
          nota: 'Ano de teste: CBS 0,9% e IBS 0,1% destacados e COMPENSADOS com PIS/COFINS; quem cumpre as obrigações acessórias fica dispensado de recolher (ADCT art. 125; LC 214/2025, arts. 343, 346 e 348).',
        },
        {
          ano: 2027,
          cbs: Math.max(prem.cbsRef - 0.1, 0),
          ibs: 0.1,
          pisCofins: 0,
          icmsIss: 1,
          compensavel: false,
          nota: 'CBS cobrada (referência −0,1 p.p.); PIS/COFINS extintos; IPI a zero salvo ZFM; começa o Imposto Seletivo (ADCT arts. 126–127; LC 214/2025, arts. 344 e 347).',
        },
        {
          ano: 2028,
          cbs: Math.max(prem.cbsRef - 0.1, 0),
          ibs: 0.1,
          pisCofins: 0,
          icmsIss: 1,
          compensavel: false,
          nota: 'Mesmas regras de 2027.',
        },
        {
          ano: 2029,
          cbs: prem.cbsRef,
          ibs: prem.ibsRef * 0.1,
          pisCofins: 0,
          icmsIss: 0.9,
          compensavel: false,
          nota: 'ICMS/ISS reduzidos a 9/10 (ADCT art. 128, I).',
        },
        {
          ano: 2030,
          cbs: prem.cbsRef,
          ibs: prem.ibsRef * 0.2,
          pisCofins: 0,
          icmsIss: 0.8,
          compensavel: false,
          nota: 'ICMS/ISS a 8/10 (ADCT art. 128, II).',
        },
        {
          ano: 2031,
          cbs: prem.cbsRef,
          ibs: prem.ibsRef * 0.3,
          pisCofins: 0,
          icmsIss: 0.7,
          compensavel: false,
          nota: 'ICMS/ISS a 7/10 (ADCT art. 128, III).',
        },
        {
          ano: 2032,
          cbs: prem.cbsRef,
          ibs: prem.ibsRef * 0.4,
          pisCofins: 0,
          icmsIss: 0.6,
          compensavel: false,
          nota: 'ICMS/ISS a 6/10 (ADCT art. 128, IV).',
        },
        {
          ano: 2033,
          cbs: prem.cbsRef,
          ibs: prem.ibsRef,
          pisCofins: 0,
          icmsIss: 0,
          compensavel: false,
          nota: 'ICMS e ISS extintos; IBS integral (ADCT art. 129).',
        },
      ]
      var reforma = []
      for (var a = 0; a < transicao.length; a++) {
        var tr = transicao[a]
        var antigosVivos = 0
        if (tr.icmsIss > 0) {
          antigosVivos += (aliqIcms / 100) * tr.icmsIss * Math.max(receita - receitaServ, 0)
          antigosVivos += (aliqIss / 100) * tr.icmsIss * receitaServ
        }
        if (tr.pisCofins > 0) antigosVivos += pisCofinsHoje
        var novosBrutos =
          baseIbsCbs * ((tr.cbs + tr.ibs) / 100) + receita * (prem.impostoSeletivo / 100)
        var novosCusto = tr.compensavel ? 0 : novosBrutos
        reforma.push({
          ano: tr.ano,
          cbs: stgR2(tr.cbs),
          ibs: stgR2(tr.ibs),
          pisCofinsVivo: tr.pisCofins > 0,
          icmsIssPercentual: Math.round(tr.icmsIss * 100),
          antigos: stgR2(antigosVivos),
          novosBrutos: stgR2(novosBrutos),
          novosCusto: stgR2(novosCusto),
          compensavel: tr.compensavel,
          total: stgR2(antigosVivos + novosCusto),
          deltaVsHoje: stgR2(antigosVivos + novosCusto - consumoHoje),
          nota: tr.nota,
        })
      }
      var piorAno = reforma[0]
      for (var pa = 1; pa < reforma.length; pa++)
        if (reforma[pa].deltaVsHoje > piorAno.deltaVsHoje) piorAno = reforma[pa]
      avisos.push({
        campo: 'reforma',
        texto:
          'CBS ' +
          prem.cbsRef.toFixed(2) +
          '% + IBS ' +
          prem.ibsRef.toFixed(2) +
          '% = ' +
          refConsumo.toFixed(2) +
          '% usados como PREMISSA de referência (não é alíquota oficial: depende de resolução do Senado). Crédito da cadeia considerado: R$ ' +
          baseCreditoReforma.toFixed(2) +
          '.',
      })
      if (piorAno.deltaVsHoje > 0)
        avisos.push({
          campo: 'reforma',
          texto:
            'O ano de maior carga adicional projetada é ' +
            piorAno.ano +
            ' (+R$ ' +
            piorAno.deltaVsHoje.toFixed(2) +
            ' vs. hoje). É o ponto de decisão para preço, crédito e regime.',
        })

      // ---- viabilidade econômica por oportunidade
      for (var o = 0; o < oportunidades.length; o++) {
        var op = oportunidades[o]
        var fluxo = []
        var acumulado = -op.investimento
        var anoPayback = null
        for (var y = 0; y < 5; y++) {
          var ecoAno = op.economia * Math.pow(1 + prem.crescimento / 100, y)
          var liq = ecoAno - op.custos - op.outros - (y === 0 ? op.investimento : 0)
          acumulado += liq
          fluxo.push({
            ano: 2026 + y,
            economia: stgR2(ecoAno),
            liquido: stgR2(liq),
            acumulado: stgR2(acumulado),
          })
          if (anoPayback === null && acumulado >= 0) anoPayback = 2026 + y
        }
        var vpl = 0
        for (var d = 0; d < fluxo.length; d++)
          vpl += fluxo[d].liquido / Math.pow(1 + prem.tma / 100, d + 1)
        op.viabilidade = {
          fluxo: fluxo,
          vpl: stgR2(vpl),
          paybackAno: anoPayback,
          tma: prem.tma,
          aceita: vpl > 0,
          sensibilidade: [
            { cenario: 'Base', vpl: stgR2(vpl) },
            { cenario: 'Economia −20%', vpl: stgR2(vpl * 0.8) },
            { cenario: 'Economia +20%', vpl: stgR2(vpl * 1.2) },
            { cenario: 'Custo +30%', vpl: stgR2(vpl - (op.custos + op.outros) * 0.3 * 5) },
          ],
        }
      }

      // ---- consolidação sem dupla contagem
      var porChave = {}
      var totalHistorico = 0
      var totalRecorrente = 0
      var naoSomados = []
      for (var q = 0; q < oportunidades.length; q++) {
        var it = oportunidades[q]
        if (it.classe === 'conferencia') {
          naoSomados.push({
            nome: it.nome,
            motivo: 'Conferência de aproveitamento — não é crédito novo.',
          })
          continue
        }
        if (it.classe === 'controversa') {
          naoSomados.push({
            nome: it.nome,
            motivo: 'Tese controvertida — depende de validação jurídica antes de compor o total.',
          })
          continue
        }
        if (porChave[it.chaveBase]) {
          naoSomados.push({
            nome: it.nome,
            motivo: 'Mesma base de outra oportunidade — não somar duas vezes.',
          })
          continue
        }
        porChave[it.chaveBase] = true
        if (it.tipo === 'credito_historico') totalHistorico += it.economia
        else if (it.tipo === 'economia_recorrente') totalRecorrente += it.economia
      }

      return {
        ok: true,
        geradoEm: new Date().toISOString(),
        cnpj: entrada.cnpj || '',
        nome: entrada.nome || '',
        premissas: prem,
        diagnostico: {
          receita: receita,
          cargaAtual: atualT ? atualT.total : null,
          cargaPercentual: atualT && receita ? stgR2((atualT.total / receita) * 100) : null,
          regimeAtual: regimeAtual,
          regimeRecomendado: melhor ? melhor.regime : null,
          economiaRegime: economiaRegime,
          creditosHistoricos: stgR2(totalHistorico),
          economiaRecorrente: stgR2(totalRecorrente),
          consumoHoje: consumoHoje,
          consumo2033: reforma[reforma.length - 1].total,
          piorAnoReforma: piorAno.ano,
          deltaPiorAno: piorAno.deltaVsHoje,
          creditoCadeia: stgR2(baseCreditoReforma),
        },
        regimes: comparaveis,
        melhorRegime: melhor ? melhor.regime : null,
        atualEhMelhor: !!(atualT && melhor && atualT.regime === melhor.regime),
        oportunidades: oportunidades,
        naoSomados: naoSomados,
        reforma: reforma,
        lacunas: lacunas,
        avisos: avisos,
        auditoria: [
          'Nenhum número deste resultado foi transmitido a declaração, DARF, PER/DCOMP ou cadastro de regime.',
          'Créditos históricos e economias recorrentes estão separados e não se somam entre si.',
          'Alíquota de CBS/IBS é premissa declarada, não regra fixada.',
          'Oportunidade controvertida ou de conferência fica fora do total.',
          'Aprovação humana obrigatória antes de qualquer implementação.',
        ],
      }
    }

    var out = null
    try {
      out = stgSimular(b)
    } catch (err) {
      return e.json(500, { erro: 'Falha no motor: ' + ((err && err.message) || err) })
    }

    // Trilha de auditoria — nunca derruba a resposta.
    try {
      var ev = new Record($app.findCollectionByNameOrId('stg_eventos'))
      ev.set('acao', 'simulou')
      ev.set('entidade', 'diagnostico')
      ev.set('entidade_id', b.cnpj || '')
      ev.set('detalhe', { cnpj: b.cnpj || '', nome: b.nome || '' })
      ev.set('usuario', e.auth.getString('email'))
      $app.save(ev)
    } catch (err) {}

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
