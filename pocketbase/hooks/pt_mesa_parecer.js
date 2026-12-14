// Mesa de agentes — PASSO 3: ENFILEIRA o parecer de um especialista.
// A chamada ao modelo é longa (tier reasoning) e morre se ficar dentro do request:
// medido em 14/12, o gateway cortava em 120 s e o modelo recebia "context canceled".
// Aqui só se prepara e grava o pedido; quem executa é o cron em pt_mesa_fila.js.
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
    if (['tributario', 'societario', 'negocios'].indexOf(papel) < 0)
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
    const minhas = todasFontes.filter((f) => f.papel === papel)

    // O pedido já vai pronto: o worker não precisa remontar nada.
    const pedido = {
      papel: papel,
      solicitante: e.auth.id,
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

    try {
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
      registro.set('estado', 'pendente')
      registro.set('pedido', pedido)
      registro.set('conteudo', {})
      registro.set('erro', '')
      registro.set('tentativas', 0)
      $app.save(registro)

      return e.json(202, { papel: papel, estado: 'pendente', parecerId: registro.id })
    } catch (err) {
      $app.logger().error('Mesa: falha ao enfileirar o parecer', 'erro', String(err))
      return e.json(500, { erro: 'Não foi possível enfileirar o parecer.' })
    }
  },
  $apis.requireAuth('users'),
)
