// Questionário do cliente — Pacioli Planejamento Tributário (73767). v1.4 (força redeploy)
// Rotas da EQUIPE (exigem login):
//   GET    /backend/v1/pt/questionarios               — lista (estado, prazo, contagem)
//   POST   /backend/v1/pt/questionarios               — gera para um planejamento (prefill + perguntas + token + checklist)
//   GET    /backend/v1/pt/questionarios/{id}          — detalhe completo
//   POST   /backend/v1/pt/questionarios/{id}/enviar   — envia e-mail com o link e devolve o texto WhatsApp
//   POST   /backend/v1/pt/questionarios/{id}/reenviar — reenvio (renova prazo +7d)
//   POST   /backend/v1/pt/questionarios/{id}/responder — a equipe registra respostas colhidas com o cliente
//   POST   /backend/v1/pt/questionarios/{id}/aplicar  — aplica respostas ao perfil do planejamento
//   POST   /backend/v1/pt/questionarios/{id}/cancelar — invalida o token
//   POST   /backend/v1/pt/questionarios/{id}/cobrar   — texto de cobrança
// Rotas PÚBLICAS (sem login, pelo token):
//   GET    /backend/v1/pt/qpublico/{token}            — o questionário para o cliente responder
//   POST   /backend/v1/pt/qpublico/{token}            — salva respostas (autosave; final confirma)
// Convenções Goja: nada de spread de objetos (usar Object.assign); campos JSON gravados
// como OBJETO (nunca JSON.stringify — o PocketBase serializa sozinho e string dupla quebra a leitura).

// --------------------------------------------------------------------------- lista
routerAdd(
  'GET',
  '/backend/v1/pt/questionarios',
  (e) => {
    const jval = (v) => {
      let x = v
      if (Array.isArray(x) && x.length && typeof x[0] === 'number') {
        let s = ''
        for (let i = 0; i < x.length; i++) s += String.fromCharCode(x[i])
        x = s
      }
      for (let i = 0; i < 3 && typeof x === 'string'; i++) {
        try {
          x = JSON.parse(x)
        } catch (err) {
          return null
        }
      }
      return x
    }
    const lista = $app.findRecordsByFilter('pt_questionarios', "id != ''", '-updated', 500, 0)
    return e.json(
      200,
      lista.map((r) => {
        const perguntas = jval(r.get('perguntas')) || []
        const respostas = jval(r.get('respostas_cliente')) || {}
        return {
          id: r.id,
          cnpj: r.getString('cnpj'),
          planejamento: r.getString('planejamento'),
          estado: r.getString('estado'),
          token: r.getString('token'),
          prazo: r.getString('prazo') || '',
          enviado_em: r.getString('enviado_em') || '',
          respondido_em: r.getString('respondido_em') || '',
          canal_email: r.getBool('canal_email'),
          canal_whatsapp: r.getBool('canal_whatsapp'),
          email_destino: r.getString('email_destino') || '',
          telefone_destino: r.getString('telefone_destino') || '',
          total: Array.isArray(perguntas) ? perguntas.length : 0,
          respondidas:
            respostas && typeof respostas === 'object' ? Object.keys(respostas).length : 0,
          updated: r.getString('updated'),
        }
      }),
    )
  },
  $apis.requireAuth(),
)

// --------------------------------------------------------------------------- criar/gerar
routerAdd(
  'POST',
  '/backend/v1/pt/questionarios',
  (e) => {
    let b = {}
    try {
      b = e.requestInfo().body || {}
    } catch (err) {
      b = {}
    }
    const plId = String(b.planejamento || '')
    if (!plId) return e.json(422, { erro: 'Informe o planejamento.' })
    let plano
    try {
      plano = $app.findRecordById('pt_planejamentos', plId)
    } catch (err) {
      return e.json(404, { erro: 'Planejamento não encontrado.' })
    }
    const jval = (v) => {
      let x = v
      if (Array.isArray(x) && x.length && typeof x[0] === 'number') {
        let s = ''
        for (let i = 0; i < x.length; i++) s += String.fromCharCode(x[i])
        x = s
      }
      for (let i = 0; i < 3 && typeof x === 'string'; i++) {
        try {
          x = JSON.parse(x)
        } catch (err) {
          return null
        }
      }
      return x
    }
    const dados = jval(plano.get('dados')) || {}
    const perfil = (dados && dados.perfil) || {}
    const cnpj = plano.getString('cnpj')
    if (!/^\d{14}$/.test(cnpj)) return e.json(422, { erro: 'CNPJ inválido no planejamento.' })

    const ativos = $app.findRecordsByFilter(
      'pt_questionarios',
      "planejamento = {:p} && estado != 'respondido' && estado != 'cancelado'",
      '-updated',
      1,
      0,
      { p: plId },
    )
    if (ativos.length) {
      const r = ativos[0]
      return e.json(200, { ok: true, existente: true, id: r.id, estado: r.getString('estado') })
    }

    const hoje = new Date()
    const fmtData = (d) => d.toISOString().slice(0, 10) + ' 00:00:00.000Z'
    const hojeStr = hoje.toISOString().slice(0, 10)
    const avisos = []
    const origem = {}

    let regimeEmpresa = ''
    try {
      const emp = $app.findRecordsByFilter('empresas', 'cnpj = {:c}', '', 1, 0, { c: cnpj })
      if (emp.length) {
        regimeEmpresa = emp[0].getString('regime_tributacao') || ''
        if (regimeEmpresa && regimeEmpresa !== 'nao_informado')
          origem['regime'] = {
            valor: regimeEmpresa,
            fonte: 'Cadastro C Cont (empresas)',
            data: hojeStr,
          }
      }
    } catch (err) {
      /* sem cadastro local */
    }

    let escrituras = []
    const rbxUrl = ($secrets.get('RECEITANETBX_URL') || '').replace(/\/$/, '')
    const rbxChave = $secrets.get('RECEITANETBX_API_KEY') || ''
    if (rbxUrl && rbxChave) {
      try {
        const res = $http.send({
          url: rbxUrl + '/v1/sped/arquivos?cnpj=' + cnpj + '&limite=200',
          method: 'GET',
          headers: { 'X-API-Key': rbxChave, Accept: 'application/json' },
          timeout: 30,
        })
        if (res.statusCode >= 400) throw new Error('HTTP ' + res.statusCode)
        const j = res.json
        escrituras = Array.isArray(j) ? j : (j && (j.arquivos || j.itens || j.dados)) || []
      } catch (err) {
        avisos.push('Leitura do servidor fiscal falhou: gerado sem os dados de SPED.')
      }
    } else {
      avisos.push('Servidor ReceitanetBX não configurado: questionário gerado sem prefill fiscal.')
    }
    const tiposEscritura = {}
    for (let i = 0; i < escrituras.length; i++) {
      const t = String((escrituras[i] && escrituras[i].tipo) || '').toUpperCase()
      if (t) tiposEscritura[t] = (tiposEscritura[t] || 0) + 1
    }

    const perguntas = []
    let ordem = 0
    const add = (o) => {
      ordem += 1
      const p = Object.assign({}, o, { ordem: ordem })
      perguntas.push({
        id: p.id,
        campo: p.campo || null,
        bloco: p.bloco,
        ordem: p.ordem,
        label: p.label,
        tipo: p.tipo,
        opcoes: p.opcoes || null,
        unidade: p.unidade || null,
        ajuda: p.ajuda || '',
        requerido: !!p.requerido,
        prefill: p.prefill || null,
        resposta: null,
        respondidoEm: null,
        respondidoPor: null,
      })
    }
    const pf = (campo) => {
      const v = perfil[campo]
      return v === undefined || v === null || v === ''
        ? null
        : { valor: v, fonte: 'Perfil do planejamento', data: hojeStr }
    }
    const regimeAtual =
      perfil.regime ||
      (regimeEmpresa === 'simples_nacional'
        ? 'simples'
        : regimeEmpresa === 'lucro_presumido'
          ? 'presumido'
          : regimeEmpresa === 'lucro_real'
            ? 'real-anual'
            : null)

    add({
      id: 'regime_atual',
      campo: 'regime',
      bloco: 'triagem',
      label: 'Regime de tributação atual',
      tipo: 'select',
      opcoes: [
        { valor: 'simples', label: 'Simples Nacional' },
        { valor: 'presumido', label: 'Lucro Presumido' },
        { valor: 'real-anual', label: 'Lucro Real (anual)' },
        { valor: 'real-trimestral', label: 'Lucro Real (trimestral)' },
      ],
      ajuda: 'Se houver dúvida, a equipe C Cont confirma pelos sistemas.',
      requerido: true,
      prefill: regimeAtual
        ? {
            valor: regimeAtual,
            fonte: origem['regime'] ? origem['regime'].fonte : 'Perfil do planejamento',
            data: hojeStr,
          }
        : null,
    })
    add({
      id: 'regime_desde',
      campo: null,
      bloco: 'triagem',
      label: 'Desde quando neste regime? (aproximado)',
      tipo: 'data',
    })
    add({
      id: 'atividade_principal',
      campo: 'atividade',
      bloco: 'triagem',
      label: 'Descreva a atividade principal da empresa em uma frase',
      tipo: 'textarea',
      ajuda:
        'Ex.: beneficiamento de sal para atacado; locação de equipamentos; clínica odontológica.',
      prefill: pf('atividade'),
    })
    add({
      id: 'receita_anual_12m',
      campo: 'receitaAnual',
      bloco: 'triagem',
      label: 'Faturamento total dos últimos 12 meses',
      tipo: 'moeda',
      requerido: true,
      prefill: pf('receitaAnual'),
    })
    add({
      id: 'receita_mensal_media',
      campo: null,
      bloco: 'triagem',
      label: 'Receita mensal média',
      tipo: 'moeda',
    })
    add({
      id: 'receita_iss',
      campo: null,
      bloco: 'triagem',
      label: 'Receita anual com incidência de ISS',
      tipo: 'moeda',
    })
    add({
      id: 'receita_icms',
      campo: null,
      bloco: 'triagem',
      label: 'Receita anual com incidência de ICMS',
      tipo: 'moeda',
    })
    add({
      id: 'receita_exportacao',
      campo: null,
      bloco: 'triagem',
      label: 'Receita anual de exportação (se houver)',
      tipo: 'moeda',
    })
    add({
      id: 'insumos_anual',
      campo: 'comprasCreditaveis',
      bloco: 'triagem',
      label: 'Gasto anual com materiais e insumos',
      tipo: 'moeda',
      prefill: pf('comprasCreditaveis'),
    })
    add({
      id: 'empregados',
      campo: 'empregados',
      bloco: 'triagem',
      label: 'Número de funcionários',
      tipo: 'number',
      prefill: pf('empregados'),
    })
    add({
      id: 'folha_anual_12m',
      campo: 'folhaAnual',
      bloco: 'triagem',
      label: 'Gasto anual com folha de pagamento (incluindo encargos)',
      tipo: 'moeda',
      prefill: pf('folhaAnual'),
    })
    add({
      id: 'outras_despesas',
      campo: null,
      bloco: 'triagem',
      label: 'Outras despesas operacionais relevantes (R$/ano)',
      tipo: 'moeda',
    })
    add({
      id: 'passivo_tributario',
      campo: 'passivoTributario',
      bloco: 'triagem',
      label: 'Passivo tributário conhecido (valor aproximado)',
      tipo: 'moeda',
      prefill: pf('passivoTributario'),
    })
    add({
      id: 'objetivo_principal',
      campo: null,
      bloco: 'triagem',
      label: 'Qual é o objetivo principal hoje?',
      tipo: 'select',
      requerido: true,
      opcoes: [
        { valor: 'reduzir_carga', label: 'Reduzir a carga de tributos' },
        { valor: 'resolver_passivo', label: 'Resolver passivo / dívida fiscal' },
        { valor: 'reorganizar', label: 'Reorganizar a estrutura societária' },
        { valor: 'sucessao', label: 'Sucessão / patrimônio da família' },
        { valor: 'credito', label: 'Recuperar créditos' },
        { valor: 'outro', label: 'Outro' },
      ],
    })
    add({
      id: 'fiscalizacao_intimacao',
      campo: null,
      bloco: 'triagem',
      label: 'Existe fiscalização ou intimação em curso?',
      tipo: 'sim_nao',
    })
    add({
      id: 'exporta',
      campo: 'operacoes.exporta',
      bloco: 'triagem',
      label: 'A empresa exporta?',
      tipo: 'sim_nao',
    })
    add({
      id: 'importa',
      campo: 'operacoes.importa',
      bloco: 'triagem',
      label: 'A empresa importa?',
      tipo: 'sim_nao',
    })

    if (regimeAtual === 'simples') {
      add({
        id: 'anexo_simples',
        campo: 'anexoSimples',
        bloco: 'regime',
        label: 'Anexo do Simples Nacional',
        tipo: 'select',
        opcoes: [
          { valor: 'I', label: 'Anexo I — comércio' },
          { valor: 'II', label: 'Anexo II — indústria' },
          { valor: 'III', label: 'Anexo III — serviços' },
          { valor: 'IV', label: 'Anexo IV — construção/imóveis' },
          { valor: 'V', label: 'Anexo V — serviços intelectuais' },
        ],
        prefill: pf('anexoSimples'),
      })
      add({
        id: 'clientes_exigem_credito',
        campo: null,
        bloco: 'regime',
        label:
          'Alguns clientes exigem crédito de ICMS/IPI na nota (por isso compram de fora do Simples)?',
        tipo: 'sim_nao',
      })
      add({
        id: 'opcao_2027',
        campo: null,
        bloco: 'regime',
        label: 'Pretende avaliar mudança de regime para 2027 (janela Res. CGSN 186/190)?',
        tipo: 'sim_nao',
      })
    }
    if (
      regimeAtual === 'presumido' ||
      regimeAtual === 'real-anual' ||
      regimeAtual === 'real-trimestral'
    ) {
      add({
        id: 'receita_servicos',
        campo: 'receitaServicos',
        bloco: 'regime',
        label: 'Receita anual de serviços',
        tipo: 'moeda',
        prefill: pf('receitaServicos'),
      })
      add({
        id: 'incentivo_iss',
        campo: null,
        bloco: 'regime',
        label: 'Recebe incentivo de ISS no município?',
        tipo: 'sim_nao',
      })
      add({
        id: 'aliquota_iss',
        campo: 'aliquotaIss',
        bloco: 'regime',
        label: 'Alíquota de ISS do município (%)',
        tipo: 'number',
        unidade: '%',
        prefill: pf('aliquotaIss'),
      })
      add({
        id: 'lucros_dividendos',
        campo: 'societario.sociosRecebemDividendos',
        bloco: 'regime',
        label: 'Os sócios recebem distribuição de lucros além do pró-labore?',
        tipo: 'sim_nao',
      })
    }

    add({
      id: 'setores',
      campo: 'setores',
      bloco: 'setor',
      label: 'Marque os setores que descrevem a empresa',
      tipo: 'setores',
      opcoes: [
        { valor: 'industria', label: 'Indústria' },
        { valor: 'comercio', label: 'Comércio' },
        { valor: 'servicos', label: 'Serviços' },
        { valor: 'transporte', label: 'Transporte' },
        { valor: 'construcao', label: 'Construção' },
        { valor: 'saude', label: 'Saúde' },
        { valor: 'educacao', label: 'Educação' },
        { valor: 'agro', label: 'Agro' },
        { valor: 'imobiliario', label: 'Imobiliário' },
        { valor: 'alimentos', label: 'Alimentos' },
        { valor: 'bebidas', label: 'Bebidas' },
        { valor: 'veiculos', label: 'Veículos' },
        { valor: 'hotelaria', label: 'Hotelaria' },
        { valor: 'restaurante', label: 'Restaurante' },
        { valor: 'tecnologia', label: 'Tecnologia' },
        { valor: 'profIntelectual', label: 'Profissão intelectual' },
        { valor: 'financeiro', label: 'Financeiro' },
      ],
      ajuda: 'Marque todos que se aplicam.',
    })
    add({
      id: 'operacoes',
      campo: 'operacoes',
      bloco: 'operacoes',
      label: 'Marque as operações que a empresa realiza',
      tipo: 'operacoes',
      opcoes: [
        { valor: 'contribuinteIcms', label: 'Contribuinte de ICMS' },
        { valor: 'contribuinteIpi', label: 'Contribuinte de IPI' },
        { valor: 'contribuinteIss', label: 'Contribuinte de ISS' },
        { valor: 'interestadual', label: 'Vendas interestaduais' },
        { valor: 'substituicaoTributaria', label: 'Substituição tributária' },
        { valor: 'monofasicos', label: 'Produtos monofásicos' },
        { valor: 'incentivoEstadual', label: 'Incentivo fiscal estadual' },
        { valor: 'filiais', label: 'Mais de um estabelecimento/filial' },
        { valor: 'multiplasAtividades', label: 'Atividades com regimes diferentes' },
        { valor: 'intermediacao', label: 'Intermediação/agenciamento' },
        { valor: 'desoneracaoFolha', label: 'Desoneração da folha (CPRB)' },
      ],
    })

    add({
      id: 'grupo_economico',
      campo: 'societario.grupoEconomico',
      bloco: 'societario',
      label: 'Faz parte de um grupo econômico (outras empresas dos mesmos sócios)?',
      tipo: 'sim_nao',
    })
    add({
      id: 'patrimonio_imobiliario_pf',
      campo: 'societario.patrimonioImobiliarioPF',
      bloco: 'societario',
      label: 'Sócios têm imóveis na pessoa física?',
      tipo: 'sim_nao',
    })
    add({
      id: 'reorganizacao',
      campo: 'societario.reorganizacao',
      bloco: 'societario',
      label: 'Existe reorganização societária ou M&A em vista?',
      tipo: 'sim_nao',
    })
    add({
      id: 'partes_relacionadas_exterior',
      campo: 'societario.partesRelacionadasExterior',
      bloco: 'societario',
      label: 'Há sócios, empresas ou contas no exterior?',
      tipo: 'sim_nao',
    })
    add({
      id: 'pesquisa_desenvolvimento',
      campo: 'societario.pesquisaDesenvolvimento',
      bloco: 'societario',
      label: 'A empresa investe em pesquisa e desenvolvimento?',
      tipo: 'sim_nao',
    })

    add({
      id: 'compras_atez_2026',
      campo: null,
      bloco: 'transicao',
      label: 'Compras relevantes programadas até 12/2026 (R$)',
      tipo: 'moeda',
      ajuda: 'Crédito presumido de estoque na transição (LC 214/2025, art. 381 — 9,25%).',
    })
    add({
      id: 'contratos_longo_prazo',
      campo: null,
      bloco: 'transicao',
      label: 'Existem contratos de longo prazo com revisão de preços?',
      tipo: 'sim_nao',
    })
    add({
      id: 'produtos_imposto_seletivo',
      campo: null,
      bloco: 'transicao',
      label:
        'Comercializa produtos atingidos pelo Imposto Seletivo (bebidas açucaradas, cervejas, vinhos, veículos)?',
      tipo: 'sim_nao',
      ajuda: 'MP 1.399/2026 — cobrança a partir de 02/02/2027.',
    })
    add({
      id: 'revisao_precos_cbs_ibs',
      campo: null,
      bloco: 'transicao',
      label: 'Já revisou contratos e preços para CBS/IBS a partir de 2027?',
      tipo: 'sim_nao',
    })
    add({
      id: 'beneficio_icms_iss_atual',
      campo: null,
      bloco: 'transicao',
      label: 'Quais benefícios de ICMS/ISS a empresa usa hoje? (UF e município)',
      tipo: 'textarea',
    })

    const docsBase = ['esocial', 'reinf', 'informes_retencao', 'nfse', 'contratos']
    if (regimeAtual && regimeAtual !== 'simples') docsBase.push('dctfweb', 'mit')
    const docsSocietario = ['atas_escrituras', 'extratos_apos', 'apolices']
    const docsSped = {
      efd_contribuicoes: 'CONTRIBUIC',
      efd_icms_ipi: 'ICMS',
      ecd: 'ECD',
      ecf: 'ECF',
    }
    const checklist = []
    for (let i = 0; i < docsBase.length; i++)
      checklist.push({ tipo: docsBase[i], status: 'pendente' })
    for (let i = 0; i < docsSocietario.length; i++)
      checklist.push({ tipo: docsSocietario[i], status: 'pendente' })
    const temEscritura = (tipo) => {
      const ts = Object.keys(tiposEscritura)
      for (let i = 0; i < ts.length; i++) if (ts[i].indexOf(tipo) >= 0) return true
      return false
    }
    const tipos = Object.keys(docsSped)
    for (let i = 0; i < tipos.length; i++) {
      const achou = temEscritura(docsSped[tipos[i]])
      checklist.push({
        tipo: tipos[i],
        status: achou ? 'recebido' : 'pendente',
        observacao: achou ? 'Origem: servidor ReceitanetBX (escrituração já importada).' : '',
      })
    }
    checklist.push({
      tipo: 'nfe',
      status: temEscritura('NFE') ? 'recebido' : 'pendente',
      observacao: temEscritura('NFE') ? 'Origem: servidor ReceitanetBX.' : '',
    })

    function gerarToken() {
      try {
        return $security.randomStringWithAlphabet(32, 'abcdefghijkmnopqrstuvwxyz23456789')
      } catch (err) {
        let s = ''
        const a = 'abcdefghijkmnopqrstuvwxyz23456789'
        for (let i = 0; i < 32; i++) s += a.charAt(Math.floor(Math.random() * a.length))
        return s
      }
    }
    const col = $app.findCollectionByNameOrId('pt_questionarios')
    const r = new Record(col)
    r.set('cnpj', cnpj)
    r.set('planejamento', plId)
    r.set('token', gerarToken())
    r.set('estado', 'rascunho')
    r.set('criado_por', e.auth.id)
    r.set('perguntas', perguntas)
    r.set('respostas_cliente', {})
    r.set('origem_dados', origem)
    $app.save(r)

    const colDocs = $app.findCollectionByNameOrId('pt_documentos_pedido')
    const jaTem = $app
      .findRecordsByFilter('pt_documentos_pedido', 'planejamento = {:p}', '', 500, 0, { p: plId })
      .map((x) => x.getString('tipo_documento'))
    for (let i = 0; i < checklist.length; i++) {
      const d = checklist[i]
      if (jaTem.indexOf(d.tipo) >= 0) continue
      const rd = new Record(colDocs)
      rd.set('cnpj', cnpj)
      rd.set('planejamento', plId)
      rd.set('questionario', r.id)
      rd.set('tipo_documento', d.tipo)
      rd.set('status', d.status || 'pendente')
      rd.set('observacao', d.observacao || '')
      if (d.status === 'recebido') rd.set('recebido_em', fmtData(hoje))
      $app.save(rd)
    }

    return e.json(200, {
      ok: true,
      id: r.id,
      perguntas: perguntas.length,
      docs: checklist.length,
      avisos: avisos,
      escrituras: escrituras.length,
    })
  },
  $apis.requireAuth(),
)

// --------------------------------------------------------------------------- detalhe
routerAdd(
  'GET',
  '/backend/v1/pt/questionarios/{id}',
  (e) => {
    let r
    try {
      r = $app.findRecordById('pt_questionarios', e.request.pathValue('id'))
    } catch (err) {
      return e.json(404, { erro: 'Questionário não encontrado.' })
    }
    const jval = (v) => {
      let x = v
      if (Array.isArray(x) && x.length && typeof x[0] === 'number') {
        let s = ''
        for (let i = 0; i < x.length; i++) s += String.fromCharCode(x[i])
        x = s
      }
      for (let i = 0; i < 3 && typeof x === 'string'; i++) {
        try {
          x = JSON.parse(x)
        } catch (err) {
          return null
        }
      }
      return x
    }
    const perguntas = jval(r.get('perguntas')) || []
    const respostas = jval(r.get('respostas_cliente')) || {}
    return e.json(200, {
      id: r.id,
      cnpj: r.getString('cnpj'),
      planejamento: r.getString('planejamento'),
      token: r.getString('token'),
      estado: r.getString('estado'),
      canal_email: r.getBool('canal_email'),
      canal_whatsapp: r.getBool('canal_whatsapp'),
      email_destino: r.getString('email_destino') || '',
      telefone_destino: r.getString('telefone_destino') || '',
      prazo: r.getString('prazo') || '',
      enviado_em: r.getString('enviado_em') || '',
      respondido_em: r.getString('respondido_em') || '',
      perguntas: perguntas,
      respostas: respostas,
      origem_dados: jval(r.get('origem_dados')) || {},
      total: Array.isArray(perguntas) ? perguntas.length : 0,
      respondidas: respostas && typeof respostas === 'object' ? Object.keys(respostas).length : 0,
    })
  },
  $apis.requireAuth(),
)

// --------------------------------------------------------------------------- enviar
routerAdd(
  'POST',
  '/backend/v1/pt/questionarios/{id}/enviar',
  (e) => {
    let r
    try {
      r = $app.findRecordById('pt_questionarios', e.request.pathValue('id'))
    } catch (err) {
      return e.json(404, { erro: 'Questionário não encontrado.' })
    }
    if (r.getString('estado') === 'cancelado')
      return e.json(422, { erro: 'Questionário cancelado.' })
    let b = {}
    try {
      b = e.requestInfo().body || {}
    } catch (err) {
      b = {}
    }
    const SITE = (
      $secrets.get('SITE_URL') ||
      'https://pacioli-planejamento-tributario-e-inteli-020cf--preview.goskip.app'
    ).replace(/\/$/, '')
    const link = SITE + '/q/' + r.getString('token')
    const hoje = new Date()
    const fmtData = (d) => d.toISOString().slice(0, 10) + ' 00:00:00.000Z'
    const prazoStr = String(b.prazo || '')
    const prazo =
      prazoStr && /^\d{4}-\d{2}-\d{2}$/.test(prazoStr)
        ? prazoStr + ' 00:00:00.000Z'
        : fmtData(new Date(hoje.getTime() + 7 * 24 * 3600 * 1000))
    const prazoExibe = prazo.slice(0, 10).split('-').reverse().join('/')
    let plano
    try {
      plano = $app.findRecordById('pt_planejamentos', r.getString('planejamento'))
    } catch (err) {
      plano = null
    }
    const nomeEmpresa = plano ? plano.getString('nome') : r.getString('cnpj')
    const email = String(b.email || r.getString('email_destino') || '').trim()
    const telefone = String(b.telefone || r.getString('telefone_destino') || '').trim()
    const nomeLimpo = String(b.nome_contato || '').trim()
    const saudacao = nomeLimpo ? 'Olá ' + nomeLimpo + ', tudo bem? ' : 'Olá, tudo bem? '

    r.set('canal_email', b.canal_email !== false)
    r.set('canal_whatsapp', b.canal_whatsapp !== false)
    if (email) r.set('email_destino', email)
    if (telefone) r.set('telefone_destino', telefone)

    let emailOk = null
    if (r.getBool('canal_email') && email) {
      const s = $app.settings()
      const configurado = !!(s.smtp && s.smtp.enabled && s.smtp.host)
      const assunto = 'Questionário — Planejamento Tributário — ' + nomeEmpresa
      const html =
        '<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1f2937">' +
        '<h2 style="margin:0 0 8px;font-size:18px">Questionário de Planejamento Tributário</h2>' +
        '<p style="margin:0 0 12px;color:#4b5563">Olá! Para avançar no planejamento tributário da <strong>' +
        nomeEmpresa +
        '</strong>, preparamos um questionário rápido: o que já conseguimos buscar dos sistemas já vem preenchido — você confirma e completa o que falta.</p>' +
        '<p style="margin:0 0 16px"><a href="' +
        link +
        '" style="display:inline-block;background:#1e40af;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Responder o questionário</a></p>' +
        '<p style="margin:0 0 6px;color:#4b5563">O link é válido até <strong>' +
        prazoExibe +
        '</strong>. Não precisa de senha.</p>' +
        '<p style="margin:0 0 6px;color:#4b5563">Não souber alguma resposta? Marque "não sei" — nossa equipe cuida do resto.</p>' +
        '<p style="margin:12px 0 0;color:#6b7280;font-size:12px">Equipe C Cont · C Consulting Group</p>' +
        '</div>'
      const registrar = (status, detalhe) => {
        const re = new Record($app.findCollectionByNameOrId('pt_envios'))
        re.set('destinatario', nomeEmpresa)
        re.set('email', email)
        re.set('relatorio', 'questionario-link')
        re.set('assunto', assunto)
        re.set('status', status)
        re.set('detalhe', String(detalhe || '').slice(0, 1900))
        $app.save(re)
      }
      if (!configurado) {
        emailOk = false
        registrar('falhou', 'Serviço de e-mail (SMTP) não configurado no servidor.')
      } else {
        try {
          const msg = new MailerMessage({
            from: {
              address: s.meta.senderAddress,
              name: s.meta.senderName || 'C Cont Planejamento',
            },
            to: [{ address: email, name: nomeEmpresa }],
            subject: assunto,
            html: html,
          })
          $app.newMailClient().send(msg)
          registrar('enviado', 'Link: ' + link)
          emailOk = true
        } catch (err) {
          emailOk = false
          registrar('falhou', (err && err.message) || String(err))
        }
      }
    }
    r.set('estado', 'enviado')
    r.set('prazo', prazo)
    if (!r.getString('enviado_em')) r.set('enviado_em', fmtData(hoje))
    $app.save(r)

    const textoWhats =
      saudacao +
      'Aqui é a equipe C Cont. Para avançar no planejamento tributário da ' +
      nomeEmpresa +
      ', preparamos um questionário rápido — o que já conseguimos buscar dos sistemas já vem preenchido. Pode responder por este link (válido até ' +
      prazoExibe +
      '): ' +
      link +
      ' — sem senha. Qualquer dúvida, é só me chamar.'
    return e.json(200, {
      ok: true,
      link: link,
      prazo: prazo.slice(0, 10),
      whatsapp: textoWhats,
      emailOk: emailOk,
    })
  },
  $apis.requireAuth(),
)

// --------------------------------------------------------------------------- reenviar / cobrar / cancelar
routerAdd(
  'POST',
  '/backend/v1/pt/questionarios/{id}/reenviar',
  (e) => {
    let r
    try {
      r = $app.findRecordById('pt_questionarios', e.request.pathValue('id'))
    } catch (err) {
      return e.json(404, { erro: 'Questionário não encontrado.' })
    }
    const estado = r.getString('estado')
    if (estado === 'cancelado') return e.json(422, { erro: 'Questionário cancelado.' })
    const SITE = (
      $secrets.get('SITE_URL') ||
      'https://pacioli-planejamento-tributario-e-inteli-020cf--preview.goskip.app'
    ).replace(/\/$/, '')
    const link = SITE + '/q/' + r.getString('token')
    const hoje = new Date()
    const fmtData = (d) => d.toISOString().slice(0, 10) + ' 00:00:00.000Z'
    const prazo = fmtData(new Date(hoje.getTime() + 7 * 24 * 3600 * 1000))
    const prazoExibe = prazo.slice(0, 10).split('-').reverse().join('/')
    const email = r.getString('email_destino') || ''
    let plano
    try {
      plano = $app.findRecordById('pt_planejamentos', r.getString('planejamento'))
    } catch (err) {
      plano = null
    }
    const nomeEmpresa = plano ? plano.getString('nome') : r.getString('cnpj')
    let emailOk = null
    if (email) {
      const s = $app.settings()
      if (s.smtp && s.smtp.enabled && s.smtp.host) {
        const assunto = 'Lembrete — Questionário — ' + nomeEmpresa
        const html =
          '<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1f2937">' +
          '<h2 style="margin:0 0 8px;font-size:18px">Lembrete: questionário do planejamento tributário</h2>' +
          '<p style="margin:0 0 12px;color:#4b5563">Passando para lembrar do questionário da <strong>' +
          nomeEmpresa +
          '</strong>. O link foi renovado até <strong>' +
          prazoExibe +
          '</strong>:</p>' +
          '<p style="margin:0 0 16px"><a href="' +
          link +
          '" style="display:inline-block;background:#1e40af;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Responder agora</a></p>' +
          '<p style="margin:12px 0 0;color:#6b7280;font-size:12px">Equipe C Cont · C Consulting Group</p>' +
          '</div>'
        try {
          const msg = new MailerMessage({
            from: {
              address: s.meta.senderAddress,
              name: s.meta.senderName || 'C Cont Planejamento',
            },
            to: [{ address: email, name: nomeEmpresa }],
            subject: assunto,
            html: html,
          })
          $app.newMailClient().send(msg)
          const re = new Record($app.findCollectionByNameOrId('pt_envios'))
          re.set('destinatario', nomeEmpresa)
          re.set('email', email)
          re.set('relatorio', 'questionario-link-reenvio')
          re.set('assunto', assunto)
          re.set('status', 'enviado')
          re.set('detalhe', 'Link renovado: ' + link)
          $app.save(re)
          emailOk = true
        } catch (err) {
          emailOk = false
        }
      } else {
        emailOk = false
      }
    }
    r.set('prazo', prazo)
    if (estado === 'rascunho') r.set('estado', 'enviado')
    $app.save(r)
    return e.json(200, { ok: true, link: link, prazo: prazo.slice(0, 10), emailOk: emailOk })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/pt/questionarios/{id}/cobrar',
  (e) => {
    let r
    try {
      r = $app.findRecordById('pt_questionarios', e.request.pathValue('id'))
    } catch (err) {
      return e.json(404, { erro: 'Questionário não encontrado.' })
    }
    const SITE = (
      $secrets.get('SITE_URL') ||
      'https://pacioli-planejamento-tributario-e-inteli-020cf--preview.goskip.app'
    ).replace(/\/$/, '')
    const link = SITE + '/q/' + r.getString('token')
    const prazo = (r.getString('prazo') || '').slice(0, 10).split('-').reverse().join('/')
    let plano
    try {
      plano = $app.findRecordById('pt_planejamentos', r.getString('planejamento'))
    } catch (err) {
      plano = null
    }
    const nomeEmpresa = plano ? plano.getString('nome') : r.getString('cnpj')
    const texto =
      'Olá! Passando para avisar que o questionário do planejamento tributário da ' +
      nomeEmpresa +
      ' expira em ' +
      (prazo || 'breve') +
      '. Para não perder a janela de planejamento, segue o link: ' +
      link +
      ' — se preferir, nossa equipe liga e preenche junto com você em 10 minutos.'
    return e.json(200, { ok: true, link: link, whatsapp: texto })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/pt/questionarios/{id}/cancelar',
  (e) => {
    let r
    try {
      r = $app.findRecordById('pt_questionarios', e.request.pathValue('id'))
    } catch (err) {
      return e.json(404, { erro: 'Questionário não encontrado.' })
    }
    const fmtData = (d) => d.toISOString().slice(0, 10) + ' 00:00:00.000Z'
    r.set('estado', 'cancelado')
    r.set('expirado_em', fmtData(new Date()))
    $app.save(r)
    return e.json(200, { ok: true })
  },
  $apis.requireAuth(),
)

// --------------------------------------------------------------------------- responder (equipe)
routerAdd(
  'POST',
  '/backend/v1/pt/questionarios/{id}/responder',
  (e) => {
    let r
    try {
      r = $app.findRecordById('pt_questionarios', e.request.pathValue('id'))
    } catch (err) {
      return e.json(404, { erro: 'Questionário não encontrado.' })
    }
    let b = {}
    try {
      b = e.requestInfo().body || {}
    } catch (err) {
      b = {}
    }
    const itens = Array.isArray(b.respostas) ? b.respostas : []
    if (!itens.length) return e.json(422, { erro: 'Nenhuma resposta enviada.' })
    const jval = (v) => {
      let x = v
      if (Array.isArray(x) && x.length && typeof x[0] === 'number') {
        let s = ''
        for (let i = 0; i < x.length; i++) s += String.fromCharCode(x[i])
        x = s
      }
      for (let i = 0; i < 3 && typeof x === 'string'; i++) {
        try {
          x = JSON.parse(x)
        } catch (err) {
          return null
        }
      }
      return x
    }
    const respostas = jval(r.get('respostas_cliente')) || {}
    const perguntas = jval(r.get('perguntas')) || []
    if (!Array.isArray(perguntas))
      return e.json(500, { erro: 'Perguntas corrompidas no registro.' })
    const agora = new Date().toISOString()
    const nomeUsuario = e.auth ? e.auth.getString('name') || 'equipe' : 'equipe'
    const coercao = (pergunta, valor) => {
      if (
        pergunta &&
        (pergunta.tipo === 'moeda' || pergunta.tipo === 'number') &&
        typeof valor === 'string'
      ) {
        const limpo = valor.trim().replace(/\./g, '').replace(',', '.')
        if (limpo !== '' && !isNaN(Number(limpo))) return Number(limpo)
      }
      return valor
    }
    let salvas = 0
    for (let i = 0; i < itens.length; i++) {
      const it = itens[i]
      const id = String((it && it.perguntaId) || '')
      if (!id) continue
      const pergunta = perguntas.filter((p) => p.id === id)[0]
      if (!pergunta) continue
      respostas[id] = {
        valor: coercao(pergunta, it.valor === undefined ? null : it.valor),
        soube: it.soube !== false,
        origem: 'equipe',
        respondidoEm: agora,
        respondidoPor: nomeUsuario,
      }
      salvas += 1
    }
    if (!salvas) return e.json(422, { erro: 'Perguntas não encontradas no questionário.' })
    const fmtData = (d) => d.toISOString().slice(0, 10) + ' 00:00:00.000Z'
    const requeridas = perguntas.filter((p) => p.requerido).map((p) => p.id)
    let completo = true
    for (let i = 0; i < requeridas.length; i++) {
      const resp = respostas[requeridas[i]]
      if (!resp || resp.soube === false || resp.valor === null || resp.valor === undefined)
        completo = false
    }
    r.set('respostas_cliente', respostas)
    if (!r.getString('respondido_em')) r.set('respondido_em', fmtData(new Date()))
    r.set('estado', completo ? 'respondido' : 'respondido_parcial')
    $app.save(r)
    return e.json(200, {
      ok: true,
      salvas: salvas,
      respondidas: Object.keys(respostas).length,
      total: perguntas.length,
      estado: r.getString('estado'),
    })
  },
  $apis.requireAuth(),
)

// --------------------------------------------------------------------------- aplicar ao perfil
routerAdd(
  'POST',
  '/backend/v1/pt/questionarios/{id}/aplicar',
  (e) => {
    let r
    try {
      r = $app.findRecordById('pt_questionarios', e.request.pathValue('id'))
    } catch (err) {
      return e.json(404, { erro: 'Questionário não encontrado.' })
    }
    const jval = (v) => {
      let x = v
      if (Array.isArray(x) && x.length && typeof x[0] === 'number') {
        let s = ''
        for (let i = 0; i < x.length; i++) s += String.fromCharCode(x[i])
        x = s
      }
      for (let i = 0; i < 3 && typeof x === 'string'; i++) {
        try {
          x = JSON.parse(x)
        } catch (err) {
          return null
        }
      }
      return x
    }
    const perguntas = jval(r.get('perguntas')) || []
    const respostas = jval(r.get('respostas_cliente')) || {}
    if (!Array.isArray(perguntas))
      return e.json(500, { erro: 'Perguntas corrompidas no registro.' })
    let plano
    try {
      plano = $app.findRecordById('pt_planejamentos', r.getString('planejamento'))
    } catch (err) {
      return e.json(404, { erro: 'Planejamento não encontrado.' })
    }
    const dados = jval(plano.get('dados')) || {}
    const perfil = (dados && dados.perfil) || {}
    const conflitos = []
    let aplicados = 0
    const define = (obj, chave, valor) => {
      const atual = obj[chave]
      if (atual !== undefined && atual !== null && atual !== '' && atual !== valor) {
        conflitos.push({ campo: chave, atual: atual, nova: valor })
        return
      }
      if (atual === undefined || atual === null || atual === '' || atual === valor) {
        obj[chave] = valor
        aplicados += 1
      }
    }
    const setores = Object.assign({}, perfil.setores || {})
    const operacoes = Object.assign({}, perfil.operacoes || {})
    const societario = Object.assign({}, perfil.societario || {})
    for (let i = 0; i < perguntas.length; i++) {
      const p = perguntas[i]
      const resp = respostas[p.id]
      if (
        !resp ||
        resp.soube === false ||
        resp.valor === null ||
        resp.valor === undefined ||
        resp.valor === ''
      )
        continue
      const v = resp.valor
      if (!p.campo) continue
      if (p.tipo === 'setores' || p.tipo === 'operacoes') {
        const marcados = Array.isArray(v) ? v : []
        const alvo = p.tipo === 'setores' ? setores : operacoes
        for (let j = 0; j < (p.opcoes || []).length; j++)
          define(alvo, p.opcoes[j].valor, marcados.indexOf(p.opcoes[j].valor) >= 0 ? true : null)
        continue
      }
      if (p.campo.indexOf('.') < 0) {
        define(perfil, p.campo, v)
      } else {
        const partes = p.campo.split('.')
        const alvo =
          partes[0] === 'societario' ? societario : partes[0] === 'operacoes' ? operacoes : null
        if (alvo) define(alvo, partes[1], v)
        else define(perfil, p.campo, v)
      }
    }
    perfil.setores = setores
    perfil.operacoes = operacoes
    perfil.societario = societario
    dados.perfil = perfil
    plano.set('dados', dados)
    $app.save(plano)
    return e.json(200, { ok: true, aplicados: aplicados, conflitos: conflitos, perfil: perfil })
  },
  $apis.requireAuth(),
)

// --------------------------------------------------------------------------- público: ver
routerAdd('GET', '/backend/v1/pt/qpublico/{token}', (e) => {
  const token = String(e.request.pathValue('token') || '')
  let r
  try {
    r = $app.findFirstRecordByFilter('pt_questionarios', 'token = {:t}', { t: token })
  } catch (err) {
    return e.json(404, { erro: 'Link inválido.' })
  }
  const jval = (v) => {
    let x = v
    if (Array.isArray(x) && x.length && typeof x[0] === 'number') {
      let s = ''
      for (let i = 0; i < x.length; i++) s += String.fromCharCode(x[i])
      x = s
    }
    for (let i = 0; i < 3 && typeof x === 'string'; i++) {
      try {
        x = JSON.parse(x)
      } catch (err) {
        return null
      }
    }
    return x
  }
  const estado = r.getString('estado')
  if (estado === 'cancelado') return e.json(410, { erro: 'Este link foi cancelado pela equipe.' })
  const prazo = r.getString('prazo') || ''
  const expirado = !!prazo && new Date(prazo) < new Date()
  let plano
  try {
    plano = $app.findRecordById('pt_planejamentos', r.getString('planejamento'))
  } catch (err) {
    plano = null
  }
  const nomeEmpresa = plano ? plano.getString('nome') : ''
  const perguntas = jval(r.get('perguntas')) || []
  const respostas = jval(r.get('respostas_cliente')) || {}
  if (!Array.isArray(perguntas))
    return e.json(500, { erro: 'Questionário corrompido — avise a equipe C Cont.' })
  return e.json(200, {
    v: '1.7',
    empresa: nomeEmpresa,
    cnpj: r.getString('cnpj'),
    estado: expirado ? 'expirado' : estado,
    prazo: prazo.slice(0, 10),
    perguntas: perguntas,
    respostas: respostas,
    total: perguntas.length,
    respondidas: respostas && typeof respostas === 'object' ? Object.keys(respostas).length : 0,
  })
})

// --------------------------------------------------------------------------- público: responder
routerAdd('POST', '/backend/v1/pt/qpublico/{token}', (e) => {
  const token = String(e.request.pathValue('token') || '')
  let r
  try {
    r = $app.findFirstRecordByFilter('pt_questionarios', 'token = {:t}', { t: token })
  } catch (err) {
    return e.json(404, { erro: 'Link inválido.' })
  }
  const estado = r.getString('estado')
  if (estado === 'cancelado') return e.json(410, { erro: 'Este link foi cancelado pela equipe.' })
  const prazo = r.getString('prazo') || ''
  if (prazo && new Date(prazo) < new Date())
    return e.json(410, { erro: 'Este link expirou. Avise a equipe C Cont para renovar.' })
  if (estado !== 'enviado' && estado !== 'respondido_parcial')
    return e.json(422, { erro: 'Este questionário não está aberto para resposta.' })
  let b = {}
  try {
    b = e.requestInfo().body || {}
  } catch (err) {
    b = {}
  }
  const itens = Array.isArray(b.respostas) ? b.respostas : []
  if (!itens.length) return e.json(422, { erro: 'Nenhuma resposta enviada.' })
  const jval = (v) => {
    let x = v
    if (Array.isArray(x) && x.length && typeof x[0] === 'number') {
      let s = ''
      for (let i = 0; i < x.length; i++) s += String.fromCharCode(x[i])
      x = s
    }
    for (let i = 0; i < 3 && typeof x === 'string'; i++) {
      try {
        x = JSON.parse(x)
      } catch (err) {
        return null
      }
    }
    return x
  }
  const respostas = jval(r.get('respostas_cliente')) || {}
  const perguntas = jval(r.get('perguntas')) || []
  if (!Array.isArray(perguntas))
    return e.json(500, { erro: 'Questionário corrompido — avise a equipe C Cont.' })
  const agora = new Date().toISOString()
  const coercao = (pergunta, valor) => {
    if (
      pergunta &&
      (pergunta.tipo === 'moeda' || pergunta.tipo === 'number') &&
      typeof valor === 'string'
    ) {
      const limpo = valor.trim().replace(/\./g, '').replace(',', '.')
      if (limpo !== '' && !isNaN(Number(limpo))) return Number(limpo)
    }
    return valor
  }
  let salvas = 0
  for (let i = 0; i < itens.length; i++) {
    const it = itens[i]
    const id = String((it && it.perguntaId) || '')
    if (!id) continue
    const pergunta = perguntas.filter((p) => p.id === id)[0]
    if (!pergunta) continue
    respostas[id] = {
      valor: coercao(pergunta, it.valor === undefined ? null : it.valor),
      soube: it.soube !== false,
      origem: 'cliente',
      respondidoEm: agora,
      respondidoPor: null,
    }
    salvas += 1
  }
  if (!salvas) return e.json(422, { erro: 'Perguntas não encontradas no questionário.' })
  const fmtData = (d) => d.toISOString().slice(0, 10) + ' 00:00:00.000Z'
  const requeridas = perguntas.filter((p) => p.requerido).map((p) => p.id)
  let completo = true
  for (let i = 0; i < requeridas.length; i++) {
    const resp = respostas[requeridas[i]]
    if (!resp || resp.soube === false || resp.valor === null || resp.valor === undefined)
      completo = false
  }
  r.set('respostas_cliente', respostas)
  if (!r.getString('respondido_em')) r.set('respondido_em', fmtData(new Date()))
  r.set('estado', completo ? 'respondido' : 'respondido_parcial')
  $app.save(r)
  return e.json(200, {
    ok: true,
    salvas: salvas,
    respondidas: Object.keys(respostas).length,
    total: perguntas.length,
    estado: r.getString('estado'),
  })
})
