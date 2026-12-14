// Mesa de agentes — PASSO 4: ENFILEIRA a consolidação.
// O consolidador também é tier reasoning e levaria mais de 120 s: aqui só se monta o
// pedido com os pareceres concluídos e se grava como pendente. O worker (pt_mesa_fila.js)
// executa e, quando termina, aplica o FILTRO ECONÔMICO — que é código, não modelo.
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

    // Só consolida o que já tem parecer concluído: consolidar no vazio não ajuda ninguém.
    const pareceres = []
    const papeis = ['tributario', 'societario', 'negocios']
    const faltando = []
    for (let i = 0; i < papeis.length; i++) {
      try {
        // Filtro vazio não retorna linha neste runtime; usa uma condição sempre verdadeira.
        const lista = $app.findRecordsByFilter('pt_mesa_pareceres', "id != ''", 'created', 300, 0)
        let achou = null
        for (let j = 0; j < (lista || []).length; j++) {
          const x = lista[j]
          if (
            x.getString('execucao') === idExecucao &&
            x.getString('papel') === papeis[i] &&
            x.getString('estado') === 'concluido'
          )
            achou = x
        }
        if (!achou) {
          faltando.push(papeis[i])
          continue
        }
        const c = lerJson(achou, 'conteudo', {})
        if (c && Array.isArray(c.propostas)) pareceres.push({ papel: papeis[i], conteudo: c })
        else faltando.push(papeis[i])
      } catch (err) {
        faltando.push(papeis[i])
      }
    }
    if (!pareceres.length)
      return e.json(422, {
        erro: 'Nenhum especialista concluiu o parecer ainda. Aguarde a fila terminar antes de consolidar.',
        faltando: faltando,
      })

    const pedido = {
      solicitante: e.auth.id,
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

    try {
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
      registro.set('estado', 'pendente')
      registro.set('pedido', pedido)
      registro.set('conteudo', {})
      registro.set('erro', '')
      registro.set('tentativas', 0)
      $app.save(registro)

      exec.set('status', 'pesquisando')
      $app.save(exec)

      return e.json(202, {
        papel: 'consolidador',
        estado: 'pendente',
        pareceres: pareceres.length,
        faltando: faltando,
      })
    } catch (err) {
      $app.logger().error('Mesa: falha ao enfileirar a consolidação', 'erro', String(err))
      return e.json(500, { erro: 'Não foi possível enfileirar a consolidação.' })
    }
  },
  $apis.requireAuth('users'),
)
