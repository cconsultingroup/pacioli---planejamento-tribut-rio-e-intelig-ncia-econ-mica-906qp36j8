// 0034: descongela o Pacioli Strategic por inteiro.
// - As coleções de trabalho do Strategic (stg_diagnosticos, stg_oportunidades, stg_fontes
//   e a criação em stg_eventos) voltam a aceitar leitura, criação, edição e exclusão para
//   a equipe logada, como as demais telas do app. A condição "modo = 'ativo'" sai das regras.
// - A linha stg_config recebe modo = 'ativo' e os campos de congelamento são limpos.
// Não apaga nenhum dado nem coleção. Não toca nas coleções do Pacioli principal.
migrate(
  (app) => {
    const EQUIPE = "@request.auth.id != ''"

    for (const nome of ['stg_diagnosticos', 'stg_oportunidades', 'stg_fontes']) {
      const c = app.findCollectionByNameOrId(nome)
      c.listRule = EQUIPE
      c.viewRule = EQUIPE
      c.createRule = EQUIPE
      c.updateRule = EQUIPE
      c.deleteRule = EQUIPE
      app.save(c)
    }

    // Trilha de auditoria: a equipe registra eventos; edição e exclusão continuam fechadas.
    const eventos = app.findCollectionByNameOrId('stg_eventos')
    eventos.createRule = EQUIPE
    app.save(eventos)

    try {
      const cfg = app.findFirstRecordByData('stg_config', 'chave', 'pacioli_strategic')
      cfg.set('modo', 'ativo')
      cfg.set('congelado_em', '')
      cfg.set('congelado_por', '')
      cfg.set('motivo', '')
      app.save(cfg)
    } catch (_) {
      console.log('0034: linha stg_config ausente nesta cópia — nada a reativar')
    }
  },
  (app) => {
    // Descongelar não tem volta automática: a trava foi removida de propósito.
  },
)
