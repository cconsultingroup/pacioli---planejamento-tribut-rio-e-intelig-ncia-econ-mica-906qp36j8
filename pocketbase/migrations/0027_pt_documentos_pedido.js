// 0027: coleção pt_documentos_pedido — checklist documental por planejamento.
// Cada linha é um documento pedido à empresa (SPED, eSocial, contratos, escrituras…),
// com status controlado pela equipe. SPED já presente no servidor nasce como recebido.
migrate(
  (app) => {
    const EQUIPE = "@request.auth.id != ''"
    const plano = app.findCollectionByNameOrId('pt_planejamentos')
    const questionario = app.findCollectionByNameOrId('pt_questionarios')
    const users = app.findCollectionByNameOrId('users')
    app.save(
      new Collection({
        name: 'pt_documentos_pedido',
        type: 'base',
        listRule: EQUIPE,
        viewRule: EQUIPE,
        createRule: EQUIPE,
        updateRule: EQUIPE,
        deleteRule: EQUIPE,
        fields: [
          { name: 'cnpj', type: 'text', required: true, min: 14, max: 14, pattern: '^\\d{14}$' },
          {
            name: 'questionario',
            type: 'relation',
            collectionId: questionario.id,
            maxSelect: 1,
          },
          {
            name: 'planejamento',
            type: 'relation',
            required: true,
            collectionId: plano.id,
            maxSelect: 1,
            cascadeDelete: true,
          },
          {
            name: 'tipo_documento',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: [
              'efd_contribuicoes',
              'efd_icms_ipi',
              'ecd',
              'ecf',
              'dctfweb',
              'mit',
              'pgdasd',
              'nfe',
              'nfse',
              'esocial',
              'reinf',
              'informes_retencao',
              'contratos',
              'atas_escrituras',
              'extratos_apos',
              'apolices',
              'outros',
            ],
          },
          {
            name: 'status',
            type: 'select',
            maxSelect: 1,
            values: ['pendente', 'recebido', 'nao_aplicavel'],
          },
          { name: 'recebido_em', type: 'date' },
          { name: 'recebido_por', type: 'relation', collectionId: users.id, maxSelect: 1 },
          { name: 'observacao', type: 'text', max: 1000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_pt_docspedido_cnpj ON pt_documentos_pedido (cnpj)',
          'CREATE INDEX idx_pt_docspedido_tipo ON pt_documentos_pedido (tipo_documento)',
          'CREATE INDEX idx_pt_docspedido_planejamento ON pt_documentos_pedido (planejamento)',
        ],
      }),
    )
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('pt_documentos_pedido'))
    } catch (err) {
      // já removida
    }
  },
)
