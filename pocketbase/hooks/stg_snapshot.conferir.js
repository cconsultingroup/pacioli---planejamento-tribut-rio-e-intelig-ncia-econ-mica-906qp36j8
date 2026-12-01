// GET /backend/v1/stg/snapshot-conferir — confere se o Pacioli continua igual ao ponto de retorno.
// Conta registros das coleções do Pacioli e compara com o retrato gravado. SÓ LEITURA:
// não altera nenhum registro do Pacioli. É a prova de que o Strategic não mexeu no que existia.
function stgContar() {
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
  var out = {}
  var total = 0
  for (var i = 0; i < cols.length; i++) {
    var n = -1
    try {
      n = $app.countRecords(cols[i])
    } catch (err) {
      n = -1
    }
    out[cols[i]] = n
    if (n > 0) total += n
  }
  return { contagens: out, total: total }
}
routerAdd(
  'GET',
  '/backend/v1/stg/snapshot-conferir',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    var atual = stgContar()
    var cfg
    try {
      cfg = $app.findFirstRecordByData('stg_config', 'chave', 'pacioli_strategic')
    } catch (err) {
      return e.json(200, { atual: atual, referencia: null, igual: null, divergencias: [] })
    }
    var ref = cfg.getString('baseline_ref')
    var snap = null
    try {
      var lista = $app.findRecordsByFilter(
        'stg_snapshot',
        'baseline_ref = {:ref}',
        '-created',
        1,
        0,
        { ref: ref },
      )
      if (lista.length) {
        var s = lista[0]
        var obj = {}
        try {
          obj = JSON.parse(s.getString('contagens'))
        } catch (err2) {
          obj = {}
        }
        snap = {
          em: s.getString('em'),
          rotulo: s.getString('rotulo'),
          contagens: obj,
          total: s.getInt('total_registros'),
        }
      }
    } catch (err) {
      snap = null
    }
    var divergencias = []
    if (snap) {
      for (var k in snap.contagens) {
        if (Object.prototype.hasOwnProperty.call(snap.contagens, k)) {
          if (Number(snap.contagens[k]) !== Number(atual.contagens[k]))
            divergencias.push({ colecao: k, antes: snap.contagens[k], agora: atual.contagens[k] })
        }
      }
    }
    return e.json(200, {
      atual: atual,
      referencia: snap,
      baselineRef: ref,
      igual: snap ? divergencias.length === 0 : null,
      divergencias: divergencias,
    })
  },
  $apis.requireAuth(),
)
