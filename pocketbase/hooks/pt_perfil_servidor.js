// Preenche o perfil do planejamento com o que o servidor ReceitanetBX já tem (ECF e EFDs).
// É o que destrava o plano: sem perfil, a triagem não tem como sugerir nada.
//
// Fonte única: a própria rota /backend/v1/pt/dados/{cnpj} deste projeto, que já monta o perfil
// (regime, receita, folha, CNAE, atividade, prejuízo, setores, operações) a partir do SPED.
//
// Regra: só grava o que veio com valor E procedência (fontes); nunca sobrescreve o que a equipe
// digitou, salvo "forcar": true.
routerAdd(
  'POST',
  '/backend/v1/pt/perfil-do-servidor/{id}',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    if (e.auth.get('ativo') === false) return e.json(403, { erro: 'Usuário inativo.' })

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

    const corpo = e.requestInfo().body || {}
    const forcar = corpo.forcar === true
    const cnpj = planejamento.getString('cnpj')
    if (!/^\d{14}$/.test(cnpj)) return e.json(422, { erro: 'O planejamento não tem CNPJ válido.' })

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

    // Chama a rota de leitura deste mesmo projeto, repassando a sessão de quem pediu.
    const site = ($secrets.get('SITE_URL') || '').replace(/\/$/, '')
    const base = site || 'http://127.0.0.1:8090'
    const token = e.request.header.get('Authorization') || ''
    let dados
    try {
      const r = $http.send({
        url: base + '/backend/v1/pt/dados/' + cnpj,
        method: 'GET',
        headers: { Authorization: token, Accept: 'application/json' },
        timeout: 120,
      })
      if (r.statusCode >= 400) {
        const j = r.json || {}
        return e.json(r.statusCode, {
          erro: j.erro || 'A leitura do servidor falhou (HTTP ' + r.statusCode + ').',
        })
      }
      dados = r.json || {}
    } catch (err) {
      return e.json(502, { erro: 'Não foi possível consultar o servidor ReceitanetBX agora.' })
    }

    const doServidor = dados.perfil || {}
    const fontes = doServidor.fontes || {}
    if (!dados.ecf && !dados.contrib && !dados.icms)
      return e.json(422, {
        erro: 'O servidor não tem SPED desta empresa, então não há o que puxar. Envie os arquivos pela aba do servidor ou preencha o perfil à mão — o plano pode ser gerado assim mesmo.',
        semSped: true,
      })

    const dadosPl = lerJson(planejamento, 'dados', {})
    const perfilAtual = dadosPl.perfil || {}
    const novo = Object.assign({}, perfilAtual)

    const preenchidos = []
    const mantidos = []
    const semDado = []

    const CAMPOS = [
      'regime',
      'uf',
      'municipio',
      'cnae',
      'atividade',
      'receitaAnual',
      'receitaServicos',
      'lucroContabil',
      'folhaAnual',
      'empregados',
      'comprasCreditaveis',
      'investimentoAnual',
      'passivoTributario',
      'prejuizoFiscal',
      'aliquotaIcms',
      'aliquotaIss',
      'encargoPatronal',
    ]
    for (let i = 0; i < CAMPOS.length; i++) {
      const k = CAMPOS[i]
      const v = doServidor[k]
      if (v === null || v === undefined || v === '') {
        semDado.push(k)
        continue
      }
      // Só considera procedente o que o servidor marcou em fontes.
      if (!fontes[k]) {
        semDado.push(k)
        continue
      }
      const atual = perfilAtual[k]
      const vazio = atual === null || atual === undefined || atual === ''
      if (!vazio && !forcar) {
        mantidos.push(k)
        continue
      }
      novo[k] = v
      preenchidos.push(k)
    }

    const blocos = ['setores', 'operacoes', 'societario']
    for (let b = 0; b < blocos.length; b++) {
      const bloco = blocos[b]
      const origem = doServidor[bloco]
      if (!origem || typeof origem !== 'object') continue
      const alvo = Object.assign({}, perfilAtual[bloco] || {})
      const chaves = Object.keys(origem)
      for (let i = 0; i < chaves.length; i++) {
        const k = chaves[i]
        const v = origem[k]
        if (v === null || v === undefined) continue
        if (!fontes[bloco + '.' + k]) continue
        const atual = alvo[k]
        const vazio = atual === null || atual === undefined
        if (!vazio && !forcar) continue
        alvo[k] = v
        preenchidos.push(bloco + '.' + k)
      }
      novo[bloco] = alvo
    }

    dadosPl.perfil = novo
    if (!dadosPl.atual) dadosPl.atual = { anoReferencia: 2025, valores: {}, fontes: {} }
    if (!dadosPl.atual.anoReferencia) dadosPl.atual.anoReferencia = 2025

    try {
      planejamento.set('dados', dadosPl)
      $app.save(planejamento)
    } catch (err) {
      $app.logger().error('Perfil do servidor: falha ao gravar', 'erro', String(err))
      return e.json(500, { erro: 'Os dados foram lidos, mas não puderam ser gravados.' })
    }

    return e.json(200, {
      preenchidos: preenchidos,
      mantidos: mantidos,
      semDadoNoServidor: semDado,
      perfil: novo,
      temEcf: !!dados.ecf,
      temContrib: !!dados.contrib,
      temIcms: !!dados.icms,
      ecf: dados.ecf || null,
      contrib: dados.contrib || null,
      avisos: dados.avisos || [],
      fontes: fontes,
    })
  },
  $apis.requireAuth('users'),
)
