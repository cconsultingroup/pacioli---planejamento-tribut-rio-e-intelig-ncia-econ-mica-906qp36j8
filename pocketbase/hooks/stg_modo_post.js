// POST /backend/v1/stg/modo — liga e desliga a TRAVA. SÓ administrador geral.
// congelado = para tudo: as demais rotas do Strategic respondem 423 e as coleções
// stg_* recusam gravação por REGRA DO BANCO (fail-closed), não só na tela.
// Esta é a única porta que escreve em stg_config: as regras da coleção negam escrita direta.
routerAdd(
  'POST',
  '/backend/v1/stg/modo',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    if (e.auth.getBool('admin') !== true)
      return e.json(403, { erro: 'Só o administrador geral liga ou desliga a trava do Strategic.' })

    var b = {}
    try {
      b = e.requestInfo().body || {}
    } catch (err) {
      b = {}
    }
    var alvo = String(b.modo || '')
    if (alvo !== 'ativo' && alvo !== 'congelado')
      return e.json(422, { erro: 'Informe modo "ativo" ou "congelado".' })

    var r
    try {
      r = $app.findFirstRecordByData('stg_config', 'chave', 'pacioli_strategic')
    } catch (err) {
      return e.json(500, { erro: 'Configuração do Strategic não encontrada.' })
    }
    var antes = r.getString('modo')
    r.set('modo', alvo)
    if (alvo === 'congelado') {
      r.set('congelado_em', new Date().toISOString())
      r.set('congelado_por', e.auth.getString('email'))
      r.set('motivo', String(b.motivo || 'Congelado por decisão do administrador.'))
    } else {
      r.set('motivo', '')
      r.set('congelado_em', '')
      r.set('congelado_por', '')
    }
    $app.save(r)

    try {
      var ev = new Record($app.findCollectionByNameOrId('stg_eventos'))
      ev.set('acao', alvo === 'congelado' ? 'congelou' : 'descongelou')
      ev.set('entidade', 'config')
      ev.set('entidade_id', 'pacioli_strategic')
      ev.set('detalhe', { de: antes, para: alvo, motivo: String(b.motivo || '') })
      ev.set('usuario', e.auth.getString('email'))
      $app.save(ev)
    } catch (err) {}

    return e.json(200, { ok: true, modo: alvo, antes: antes })
  },
  $apis.requireAuth(),
)
