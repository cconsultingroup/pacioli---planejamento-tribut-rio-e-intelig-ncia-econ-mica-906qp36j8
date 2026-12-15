// DIAGNÓSTICO TEMPORÁRIO (remover depois): mostra os registros da ECF que carregam
// IRPJ/CSLL de uma empresa, para descobrir por que a CSLL do Lucro Presumido não sai.
routerAdd(
  'GET',
  '/backend/v1/pt/_diag_ecf/{cnpj}',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    const cnpj = e.request.pathValue('cnpj')
    if (!/^\d{14}$/.test(cnpj)) return e.json(422, { erro: 'CNPJ inválido.' })
    const urlBase = ($secrets.get('RECEITANETBX_URL') || '').replace(/\/$/, '')
    const chave = $secrets.get('RECEITANETBX_API_KEY') || ''
    if (!urlBase || !chave) return e.json(503, { erro: 'Sem secret da API.' })

    const get = (caminho) => {
      try {
        const r = $http.send({
          url: urlBase + caminho,
          method: 'GET',
          headers: { 'X-API-Key': chave, Accept: 'application/json' },
          timeout: 60,
        })
        if (r.statusCode >= 400) return { erro: 'HTTP ' + r.statusCode }
        return r.json
      } catch (err) {
        return { erro: String(err && err.message) }
      }
    }

    const arquivos = get('/v1/sped/arquivos?cnpj=' + cnpj + '&tipo=ECF&limite=20')
    const lista = (arquivos && arquivos.arquivos) || []
    if (!lista.length) return e.json(200, { cnpj: cnpj, arquivos: 0, aviso: 'sem ECF' })

    let alvo = lista[0]
    for (let i = 1; i < lista.length; i++)
      if (Number(lista[i].id) > Number(alvo.id)) alvo = lista[i]

    // Devolve TODAS as linhas do registro, com código e texto, para achar a CSLL a pagar.
    const todas = (reg) => {
      const r = get('/v1/sped/arquivos/' + alvo.id + '/registros/' + reg + '?limite=200')
      const linhas = (r && r.linhas) || []
      return linhas.map((l) => ({
        l: l.linha,
        cod: l.campos[1],
        desc: String(l.campos[2] || '').slice(0, 70),
        v3: l.campos[3],
        v4: l.campos[4],
      }))
    }

    return e.json(200, {
      cnpj: cnpj,
      arquivo: alvo.nome,
      id: alvo.id,
      ano: String(alvo.dt_ini || '').slice(0, 4),
      P300: todas('P300'),
      P400: todas('P400'),
    })
  },
  $apis.requireAuth('users'),
)
