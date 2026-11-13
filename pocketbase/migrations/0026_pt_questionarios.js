// 0026: coleção pt_questionarios — questionário do cliente por planejamento.
// Token público (link /q/{token}), estado do ciclo, perguntas geradas e respostas.
// Acesso só com login (equipe); o cliente responde apenas pela rota pública do hook.
migrate(
  (app) => {
    const EQUIPE = "@request.auth.id != ''"
    const plano = app.findCollectionByNameOrId('pt_planejamentos')
    const users = app.findCollectionByNameOrId('users')
    app.save(
      new Collection({
        name: 'pt_questionarios',
        type: 'base',
        listRule: EQUIPE,
        viewRule: EQUIPE,
        createRule: EQUIPE,
        updateRule: EQUIPE,
        deleteRule: EQUIPE,
        fields: [
          { name: 'cnpj', type: 'text', required: true, min: 14, max: 14, pattern: '^\\d{14}$' },
          {
            name: 'planejamento',
            type: 'relation',
            required: true,
            collectionId: plano.id,
            maxSelect: 1,
            cascadeDelete: true,
          },
          { name: 'token', type: 'text', required: true, min: 20, max: 40 },
          {
            name: 'estado',
            type: 'select',
            maxSelect: 1,
            values: ['rascunho', 'enviado', 'respondido_parcial', 'respondido', 'cancelado'],
          },
          { name: 'canal_email', type: 'bool' },
          { name: 'canal_whatsapp', type: 'bool' },
          { name: 'email_destino', type: 'text', max: 200 },
          { name: 'telefone_destino', type: 'text', max: 30 },
          {
            name: 'criado_por',
            type: 'relation',
            required: true,
            collectionId: users.id,
            maxSelect: 1,
          },
          { name: 'prazo', type: 'date' },
          { name: 'enviado_em', type: 'date' },
          { name: 'respondido_em', type: 'date' },
          { name: 'expirado_em', type: 'date' },
          { name: 'perguntas', type: 'json', maxSize: 5000000 },
          { name: 'respostas_cliente', type: 'json', maxSize: 5000000 },
          { name: 'origem_dados', type: 'json', maxSize: 1000000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_pt_questionarios_token ON pt_questionarios (token)',
          'CREATE INDEX idx_pt_questionarios_cnpj ON pt_questionarios (cnpj)',
          'CREATE INDEX idx_pt_questionarios_estado ON pt_questionarios (estado)',
          'CREATE INDEX idx_pt_questionarios_planejamento ON pt_questionarios (planejamento)',
        ],
      }),
    )
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('pt_questionarios'))
    } catch (err) {
      // já removida
    }
  },
)
