// GET /backend/v1/stg/modo — estado da TRAVA do Pacioli Strategic (qualquer usuário logado lê).
// Devolve também o ponto de retorno: versão, hash e o que existia quando o retrato foi tirado.
function stgCfgLeitura() {
  var c = $app.findFirstRecordByData('stg_config', 'chave', 'pacioli_strategic')
  var snap = []
  try {
    snap = $app.findRecordsByFilter('stg_snapshot', 'baseline_ref = {:ref}', '-created', 5, 0, {
      ref: c.getString('baseline_ref'),
    })
  } catch (err) {
    snap = []
  }
  return {
    modo: c.getString('modo') || 'ativo',
    baselineRef: c.getString('baseline_ref'),
    baselineVersao: c.getString('baseline_versao'),
    baselineEm: c.getString('baseline_em'),
    congeladoEm: c.getString('congelado_em'),
    congeladoPor: c.getString('congelado_por'),
    motivo: c.getString('motivo'),
    aviso: c.getString('aviso'),
    snapshots: snap.map(function (s) {
      return {
        em: s.getString('em'),
        rotulo: s.getString('rotulo'),
        total: s.getInt('total_registros'),
      }
    }),
  }
}
routerAdd(
  'GET',
  '/backend/v1/stg/modo',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    try {
      return e.json(200, stgCfgLeitura())
    } catch (err) {
      return e.json(200, {
        modo: 'congelado',
        aviso: 'Configuração ausente: o Strategic está trancado até a configuração existir.',
        snapshots: [],
      })
    }
  },
  $apis.requireAuth(),
)
