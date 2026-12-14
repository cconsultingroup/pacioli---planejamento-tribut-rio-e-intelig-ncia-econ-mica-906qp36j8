// Mesa de agentes — PASSO 5: releitura. Devolve a última rodada do planejamento com os pareceres
// e o plano já filtrado, para a tela reabrir sem gastar modelo.
routerAdd(
  'GET',
  '/backend/v1/pt/mesa/{planejamento}/ultima',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    if (e.auth.get('ativo') === false) return e.json(403, { erro: 'Usuário inativo.' })

    const idPlanejamento = e.request.pathValue('planejamento')
    if (!/^[a-z0-9]{15}$/.test(idPlanejamento))
      return e.json(404, { erro: 'Planejamento não encontrado.' })
    if (idPlanejamento === 'undefined') return e.json(200, { rodada: null })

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

    let exec = null
    try {
      const lista = $app.findRecordsByFilter(
        'pt_mesa_execucoes',
        'planejamento = {:p}',
        '-created',
        1,
        0,
        { p: idPlanejamento },
      )
      if (lista && lista.length) exec = lista[0]
    } catch (err) {
      exec = null
    }
    if (!exec) return e.json(200, { rodada: null })

    const pareceres = []
    try {
      const lista = $app.findRecordsByFilter(
        'pt_mesa_pareceres',
        'execucao = {:e}',
        'created',
        100,
        0,
        { e: exec.id },
      )
      for (let i = 0; i < (lista || []).length; i++) {
        const r = lista[i]
        pareceres.push({
          papel: r.getString('papel'),
          estado: r.getString('estado'),
          conteudo: lerJson(r, 'conteudo', null),
          erro: r.getString('erro'),
          duracaoMs: r.get('duracao_ms'),
        })
      }
    } catch (err) {
      // sem pareceres ainda
    }

    return e.json(200, {
      rodada: {
        execucao: exec.id,
        planejamento: idPlanejamento,
        nome: exec.getString('nome'),
        objetivo: exec.getString('objetivo'),
        status: exec.getString('status'),
        fontes: lerJson(exec, 'fontes', []),
        avisos: lerJson(exec, 'avisos', []),
        resumo: exec.getString('resumo'),
        totais: lerJson(exec, 'totais', null),
        plano: lerJson(exec, 'plano', null),
        consultadoEm: exec.getString('consultado_em'),
        consolidadoEm: exec.getString('consolidado_em'),
        criadoPor: exec.getString('criado_por'),
        pareceres: pareceres,
      },
    })
  },
  $apis.requireAuth('users'),
)
