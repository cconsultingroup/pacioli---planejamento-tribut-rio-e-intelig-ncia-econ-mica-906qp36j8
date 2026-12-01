// POST /backend/v1/stg/snapshot-registrar — grava um retrato novo das contagens (admin geral).
// Serve para marcar "a partir daqui" antes de uma rodada de trabalho.
// Não altera nada no Pacioli: só conta registros e grava o número em stg_snapshot.
routerAdd(
  'POST',
  '/backend/v1/stg/snapshot-registrar',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    if (e.auth.getBool('admin') !== true)
      return e.json(403, { erro: 'Só o administrador geral grava o ponto de retorno.' })

    var cols = [
      'empresas',
      'pt_planejamentos',
      'pt_inteligencia',
      'pt_estrategias_extra',
      'pt_destinatarios',
      'pt_envios',
      'pt_questionarios',
      'pt_documentos_pedido',
    ]
    var contagens = {}
    var total = 0
    for (var i = 0; i < cols.length; i++) {
      var n = -1
      try {
        n = $app.countRecords(cols[i])
      } catch (err) {
        n = -1
      }
      contagens[cols[i]] = n
      if (n > 0) total += n
    }

    var cfg
    try {
      cfg = $app.findFirstRecordByData('stg_config', 'chave', 'pacioli_strategic')
    } catch (err) {
      return e.json(500, { erro: 'Configuração do Strategic não encontrada.' })
    }

    var r = new Record($app.findCollectionByNameOrId('stg_snapshot'))
    r.set('baseline_ref', cfg.getString('baseline_ref'))
    r.set('em', new Date().toISOString())
    r.set('rotulo', 'Retrato conferido por ' + e.auth.getString('email'))
    r.set('contagens', contagens)
    r.set('total_registros', total)
    $app.save(r)

    try {
      var ev = new Record($app.findCollectionByNameOrId('stg_eventos'))
      ev.set('acao', 'snapshot')
      ev.set('entidade', 'snapshot')
      ev.set('entidade_id', r.id)
      ev.set('detalhe', contagens)
      ev.set('usuario', e.auth.getString('email'))
      $app.save(ev)
    } catch (err) {}

    return e.json(200, { ok: true, id: r.id, contagens: contagens, total: total })
  },
  $apis.requireAuth(),
)
