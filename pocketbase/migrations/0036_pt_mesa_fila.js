/// <reference path="../pb_data/types.d.ts" />
// 0036: Mesa de agentes — o parecer passa a ser um trabalho de fila.
//
// MOTIVO (medido em 14/12): um especialista de tier reasoning levava mais de 120 s e a
// chamada morria com "context canceled" assim que o gateway cortava a requisição HTTP.
// Trabalho longo não pode viver dentro do request: agora o POST só enfileira e um cron
// consome a fila fora do request, sem prazo de gateway.
//
// Só acrescenta campos e amplia os valores de um select desta coleção nova (0035).
migrate(
  (app) => {
    const pareceres = app.findCollectionByNameOrId('pt_mesa_pareceres')

    // O select de estado ganha 'executando' (a fila está rodando este parecer).
    const estado = pareceres.fields.getByName('estado')
    if (estado) estado.values = ['pendente', 'executando', 'concluido', 'erro']

    if (!pareceres.fields.getByName('tentativas'))
      pareceres.fields.add(new NumberField({ name: 'tentativas', onlyInt: true }))
    if (!pareceres.fields.getByName('pedido'))
      pareceres.fields.add(new JSONField({ name: 'pedido', maxSize: 4000000 }))
    if (!pareceres.fields.getByName('iniciado_em'))
      pareceres.fields.add(new DateField({ name: 'iniciado_em' }))
    if (!pareceres.fields.getByName('terminado_em'))
      pareceres.fields.add(new DateField({ name: 'terminado_em' }))

    app.save(pareceres)
  },
  (app) => {
    const pareceres = app.findCollectionByNameOrId('pt_mesa_pareceres')
    const estado = pareceres.fields.getByName('estado')
    if (estado) estado.values = ['pendente', 'concluido', 'erro']
    for (const nome of ['tentativas', 'pedido', 'iniciado_em', 'terminado_em']) {
      if (pareceres.fields.getByName(nome)) pareceres.fields.removeByName(nome)
    }
    app.save(pareceres)
  },
)
