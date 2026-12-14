// Mesa de agentes — PASSO 1: abre uma rodada de trabalho para o planejamento.
// Cria o registro da execução com o retrato do contexto que os quatro agentes vão receber.
// Não chama modelo nenhum: é rápido e pode ser repetido sem custo.
routerAdd(
  'POST',
  '/backend/v1/pt/mesa/{planejamento}/iniciar',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    if (e.auth.get('ativo') === false) return e.json(403, { erro: 'Usuário inativo.' })

    const idPlanejamento = e.request.pathValue('planejamento')
    if (!/^[a-z0-9]{15}$/.test(idPlanejamento))
      return e.json(404, { erro: 'Planejamento não encontrado.' })

    let planejamento
    try {
      planejamento = $app.findRecordById('pt_planejamentos', idPlanejamento)
      if (!$app.canAccessRecord(planejamento, e.requestInfo(), planejamento.collection().viewRule))
        return e.json(404, { erro: 'Planejamento não encontrado.' })
    } catch (err) {
      return e.json(404, { erro: 'Planejamento não encontrado.' })
    }

    const corpo = e.requestInfo().body || {}
    const objetivo = typeof corpo.objetivo === 'string' ? corpo.objetivo.trim().slice(0, 2500) : ''

    // Campo JSON no Goja pode chegar como objeto, string ou bytes — normaliza os três.
    const lerJson = (rec, campo) => {
      try {
        const v = rec.get(campo)
        if (v && typeof v === 'object' && !Array.isArray(v)) return v
        let s = ''
        if (typeof v === 'string') s = v
        else if (v && typeof v.length === 'number')
          for (let i = 0; i < v.length; i++) s += String.fromCharCode(v[i])
        if (!s) return {}
        return JSON.parse(s) || {}
      } catch (err) {
        return {}
      }
    }

    const dados = lerJson(planejamento, 'dados')
    const perfil = dados.perfil || {}
    const atual = dados.atual || {}
    const premissas = dados.premissas || {}
    const nulo = (v) => (v === undefined ? null : v)

    // Contexto enxuto: o agente não precisa do histórico inteiro, precisa do que define o caso.
    const contexto = {
      empresa: {
        nome: planejamento.getString('nome'),
        cnpj: planejamento.getString('cnpj'),
        periodo: planejamento.getString('periodo'),
        responsavel: planejamento.getString('responsavel'),
      },
      perfil: {
        uf: perfil.uf || '',
        municipio: perfil.municipio || '',
        cnae: perfil.cnae || '',
        atividade: perfil.atividade || '',
        regime: nulo(perfil.regime),
        anexoSimples: nulo(perfil.anexoSimples),
        receitaAnual: nulo(perfil.receitaAnual),
        receitaServicos: nulo(perfil.receitaServicos),
        lucroContabil: nulo(perfil.lucroContabil),
        folhaAnual: nulo(perfil.folhaAnual),
        empregados: nulo(perfil.empregados),
        comprasCreditaveis: nulo(perfil.comprasCreditaveis),
        investimentoAnual: nulo(perfil.investimentoAnual),
        passivoTributario: nulo(perfil.passivoTributario),
        prejuizoFiscal: nulo(perfil.prejuizoFiscal),
        aliquotaIcms: nulo(perfil.aliquotaIcms),
        aliquotaIss: nulo(perfil.aliquotaIss),
        encargoPatronal: nulo(perfil.encargoPatronal),
        setores: perfil.setores || {},
        operacoes: perfil.operacoes || {},
        societario: perfil.societario || {},
      },
      situacaoAtual: { anoReferencia: nulo(atual.anoReferencia), valores: atual.valores || {} },
      premissas: {
        crescimentoReceita: nulo(premissas.crescimentoReceita),
        aliquotaCbs: nulo(premissas.aliquotaCbs),
        aliquotaIbs: nulo(premissas.aliquotaIbs),
        anoBase: nulo(premissas.anoBase),
      },
      objetivo: objetivo,
    }

    try {
      const exec = new Record($app.findCollectionByNameOrId('pt_mesa_execucoes'))
      exec.set('planejamento', idPlanejamento)
      exec.set('cnpj', planejamento.getString('cnpj'))
      exec.set('nome', planejamento.getString('nome'))
      exec.set('periodo', planejamento.getString('periodo'))
      exec.set('objetivo', objetivo)
      exec.set('status', 'coletando')
      exec.set('contexto', contexto)
      exec.set('fontes', [])
      exec.set('avisos', [])
      exec.set('criado_por', e.auth.getString('email') || e.auth.id)
      exec.set('consultado_em', new Date().toISOString())
      $app.save(exec)

      return e.json(200, {
        execucao: exec.id,
        planejamento: idPlanejamento,
        nome: planejamento.getString('nome'),
        contexto: contexto,
      })
    } catch (err) {
      $app.logger().error('Mesa: falha ao abrir a rodada', 'erro', String(err))
      return e.json(500, { erro: 'Não foi possível abrir a rodada da mesa.' })
    }
  },
  $apis.requireAuth('users'),
)
