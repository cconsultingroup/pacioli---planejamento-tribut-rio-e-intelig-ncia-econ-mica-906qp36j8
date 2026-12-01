// GET /backend/v1/stg/modo — estado da TRAVA do Pacioli Strategic (qualquer usuário logado lê).
// Devolve também o ponto de retorno: versão, hash e os retratos já tirados.
// Sempre 200: uma falha aqui não pode deixar a tela sem saber se está congelado.
routerAdd(
  'GET',
  '/backend/v1/stg/modo',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    var saida = {
      modo: 'congelado',
      baselineRef: '',
      baselineVersao: '',
      baselineEm: '',
      congeladoEm: '',
      congeladoPor: '',
      motivo: '',
      aviso: 'Configuração ausente: o Strategic está trancado até a configuração existir.',
      snapshots: [],
    }
    try {
      var c = $app.findFirstRecordByData('stg_config', 'chave', 'pacioli_strategic')
      saida.modo = c.getString('modo') || 'ativo'
      saida.baselineRef = c.getString('baseline_ref')
      saida.baselineVersao = c.getString('baseline_versao')
      saida.baselineEm = c.getString('baseline_em')
      saida.congeladoEm = c.getString('congelado_em')
      saida.congeladoPor = c.getString('congelado_por')
      saida.motivo = c.getString('motivo')
      saida.aviso = c.getString('aviso')
      try {
        var snap = $app.findRecordsByFilter(
          'stg_snapshot',
          'baseline_ref = {:ref}',
          '-created',
          5,
          0,
          {
            ref: saida.baselineRef,
          },
        )
        for (var i = 0; i < snap.length; i++) {
          saida.snapshots.push({
            em: snap[i].getString('em'),
            rotulo: snap[i].getString('rotulo'),
            total: snap[i].getInt('total_registros'),
          })
        }
      } catch (err2) {
        saida.snapshots = []
      }
    } catch (err) {
      return e.json(200, saida)
    }
    return e.json(200, saida)
  },
  $apis.requireAuth(),
)
