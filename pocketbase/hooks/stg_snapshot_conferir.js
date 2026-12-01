// GET /backend/v1/stg/snapshot-conferir — confere se o Pacioli continua igual ao ponto de retorno.
// Conta registros das coleções do Pacioli e compara com o retrato gravado. SÓ LEITURA:
// não altera nenhum registro. É a prova de que o Strategic não mexeu no que já existia.
routerAdd(
  'GET',
  '/backend/v1/stg/snapshot-conferir',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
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

    var saida = {
      atual: { contagens: contagens, total: total },
      referencia: null,
      baselineRef: '',
      igual: null,
      divergencias: [],
    }
    try {
      var cfg = $app.findFirstRecordByData('stg_config', 'chave', 'pacioli_strategic')
      saida.baselineRef = cfg.getString('baseline_ref')
      var lista = $app.findRecordsByFilter(
        'stg_snapshot',
        'baseline_ref = {:ref}',
        '-created',
        1,
        0,
        {
          ref: saida.baselineRef,
        },
      )
      if (lista.length) {
        var s = lista[0]
        var obj = {}
        try {
          obj = JSON.parse(s.getString('contagens'))
        } catch (err2) {
          obj = {}
        }
        saida.referencia = {
          em: s.getString('em'),
          rotulo: s.getString('rotulo'),
          contagens: obj,
          total: s.getInt('total_registros'),
        }
        for (var k in obj) {
          if (Object.prototype.hasOwnProperty.call(obj, k)) {
            if (Number(obj[k]) !== Number(contagens[k]))
              saida.divergencias.push({ colecao: k, antes: obj[k], agora: contagens[k] })
          }
        }
        saida.igual = saida.divergencias.length === 0
      }
    } catch (err) {}
    return e.json(200, saida)
  },
  $apis.requireAuth(),
)
