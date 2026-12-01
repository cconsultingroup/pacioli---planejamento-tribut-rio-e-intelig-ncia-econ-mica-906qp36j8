// POST /backend/v1/stg/modo — liga e desliga a TRAVA. SÓ administrador geral.
// congelado = para tudo: nenhuma das rotas do Strategic calcula ou grava, e as
// coleções stg_* recusam escrita por regra do banco (fail-closed), não só na tela.
// Esta é a única porta que escreve em stg_config: as regras da coleção negam escrita direta.
function stgCfgReg() {
  return $app.findFirstRecordByData('stg_config', 'chave', 'pacioli_strategic')
}
function stgCfgEvento(acao, detalhe, usuario) {
  try {
    var r = new Record($app.findCollectionByNameOrId('stg_eventos'))
    r.set('acao', acao)
    r.set('entidade', 'config')
    r.set('entidade_id', 'pacioli_strategic')
    r.set('detalhe', detalhe || {})
    r.set('usuario', usuario || '')
    $app.save(r)
  } catch (err) {}
}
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
    var r = stgCfgReg()
    var antes = r.getString('modo')
    r.set('modo', alvo)
    if (alvo === 'congelado') {
      r.set('congelado_em', new Date().toISOString())
      r.set('congelado_por', e.auth.getString('email'))
      r.set('motivo', String(b.motivo || 'Congelado por decisão do administrador.'))
    } else {
      r.set('motivo', '')
    }
    $app.save(r)
    stgCfgEvento(
      alvo === 'congelado' ? 'congelou' : 'descongelou',
      { de: antes, para: alvo, motivo: String(b.motivo || '') },
      e.auth.getString('email'),
    )
    return e.json(200, { ok: true, modo: alvo, antes: antes })
  },
  $apis.requireAuth(),
)
