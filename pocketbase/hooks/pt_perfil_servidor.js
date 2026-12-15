// Grava no perfil do planejamento o que o servidor ReceitanetBX já sabe (ECF e EFDs).
// É o que destrava o plano: sem perfil, a triagem não tem como sugerir nada.
//
// A tela busca a leitura em /backend/v1/pt/dados/{cnpj} (rota que já monta o perfil e a
// procedência de cada campo) e envia o resultado aqui. O servidor NÃO confia na tela:
// só grava campo que venha com valor E com procedência declarada em fontes.
// Nunca sobrescreve o que a equipe digitou, salvo "forcar": true.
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
    const leitura = corpo.leitura || null
    if (!leitura || typeof leitura !== 'object')
      return e.json(422, { erro: 'Faltou a leitura do servidor no pedido.' })

    const doServidor = leitura.perfil || {}
    const fontes = doServidor.fontes || {}

    if (!leitura.ecf && !leitura.contrib && !leitura.icms)
      return e.json(422, {
        erro: 'O servidor não tem SPED desta empresa, então não há o que puxar. Envie os arquivos pela aba do servidor ou preencha o perfil à mão — o plano pode ser gerado assim mesmo.',
        semSped: true,
      })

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
      // Procedência obrigatória: o servidor só vale como fonte para o que ele mesmo declarou.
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
      temEcf: !!leitura.ecf,
      temContrib: !!leitura.contrib,
      temIcms: !!leitura.icms,
      ecf: leitura.ecf || null,
      contrib: leitura.contrib || null,
      avisos: leitura.avisos || [],
      fontes: fontes,
    })
  },
  $apis.requireAuth('users'),
)
