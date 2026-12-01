// 0029: Pacioli Strategic — governança, trava de segurança e coleções do Strategic.
//
// REGRA INVIOLÁVEL DESTA MIGRAÇÃO: ela só CRIA coleções novas com prefixo stg_.
// Não altera, renomeia, reescreve nem apaga nada do Pacioli existente
// (users, empresas, pt_planejamentos, pt_inteligencia, pt_estrategias_extra,
// pt_destinatarios, pt_envios, pt_questionarios, pt_documentos_pedido).
//
// A TRAVA: as coleções de trabalho do Strategic só aceitam escrita enquanto
// stg_config.modo = 'ativo'. Quando alguém põe modo = 'congelado', o banco
// recusa gravação por regra (fail-closed) — não é só a tela que esconde.
migrate(
  (app) => {
    // Equipe logada E strategic ativo. Se a linha de configuração faltar, ninguém
    // escreve: prefiro trancado a destrancado por acidente.
    const ABERTO =
      "@request.auth.id != '' && @collection.stg_config.chave = 'pacioli_strategic' && @collection.stg_config.modo = 'ativo'"
    const EQUIPE = "@request.auth.id != ''"

    // --- configuração única do Strategic (é aqui que vive o modo) ---
    app.save(
      new Collection({
        name: 'stg_config',
        type: 'base',
        listRule: EQUIPE,
        viewRule: EQUIPE,
        // Escrita só pelas rotas próprias (que exigem administrador geral).
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'chave', type: 'text', required: true, min: 1, max: 40 },
          { name: 'modo', type: 'select', maxSelect: 1, values: ['ativo', 'congelado'] },
          { name: 'baseline_ref', type: 'text', max: 60 },
          { name: 'baseline_versao', type: 'text', max: 40 },
          { name: 'baseline_em', type: 'date' },
          { name: 'congelado_em', type: 'date' },
          { name: 'congelado_por', type: 'text', max: 200 },
          { name: 'motivo', type: 'text', max: 1000 },
          { name: 'aviso', type: 'text', max: 2000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE UNIQUE INDEX idx_stg_config_chave ON stg_config (chave)'],
      }),
    )

    // --- retrato do estado de referência (contagens do que existia antes) ---
    app.save(
      new Collection({
        name: 'stg_snapshot',
        type: 'base',
        listRule: EQUIPE,
        viewRule: EQUIPE,
        createRule: EQUIPE,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'baseline_ref', type: 'text', required: true, max: 60 },
          { name: 'em', type: 'date' },
          { name: 'rotulo', type: 'text', max: 200 },
          { name: 'contagens', type: 'json', maxSize: 200000 },
          { name: 'total_registros', type: 'number', onlyInt: true },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_stg_snapshot_ref ON stg_snapshot (baseline_ref)'],
      }),
    )

    // --- diagnóstico empresarial por cliente (etapas 01 a 04 do fluxo) ---
    app.save(
      new Collection({
        name: 'stg_diagnosticos',
        type: 'base',
        listRule: ABERTO,
        viewRule: ABERTO,
        createRule: ABERTO,
        updateRule: ABERTO,
        deleteRule: ABERTO,
        fields: [
          { name: 'cnpj', type: 'text', required: true, min: 14, max: 14, pattern: '^\\d{14}$' },
          { name: 'nome', type: 'text', max: 300 },
          { name: 'periodo', type: 'text', max: 60 },
          { name: 'responsavel', type: 'text', max: 120 },
          {
            name: 'estagio',
            type: 'select',
            maxSelect: 1,
            values: [
              'cadastro',
              'coleta',
              'diagnostico',
              'pesquisa',
              'simulacao',
              'viabilidade',
              'auditoria',
              'entregue',
            ],
          },
          { name: 'dados', type: 'json', maxSize: 10000000 },
          { name: 'lacunas', type: 'json', maxSize: 1000000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_stg_diag_cnpj ON stg_diagnosticos (cnpj)',
          'CREATE INDEX idx_stg_diag_estagio ON stg_diagnosticos (estagio)',
        ],
      }),
    )

    // --- registro obrigatório de cada oportunidade (seção 11 do documento) ---
    app.save(
      new Collection({
        name: 'stg_oportunidades',
        type: 'base',
        listRule: ABERTO,
        viewRule: ABERTO,
        createRule: ABERTO,
        updateRule: ABERTO,
        deleteRule: ABERTO,
        fields: [
          { name: 'cnpj', type: 'text', required: true, min: 14, max: 14, pattern: '^\\d{14}$' },
          { name: 'diagnostico', type: 'text', max: 40 },
          { name: 'nome', type: 'text', required: true, max: 300 },
          {
            name: 'tributo',
            type: 'select',
            maxSelect: 1,
            values: [
              'IRPJ',
              'CSLL',
              'PIS',
              'COFINS',
              'ICMS',
              'IPI',
              'ISS',
              'DAS',
              'INSS',
              'FGTS',
              'IRRF',
              'CBS',
              'IBS',
              'IS',
              'IRPF',
              'OUTROS',
            ],
          },
          {
            name: 'horizonte',
            type: 'select',
            maxSelect: 1,
            values: ['passado', 'presente', 'futuro'],
          },
          {
            name: 'tipo',
            type: 'select',
            maxSelect: 1,
            values: ['credito_historico', 'economia_recorrente', 'oportunidade_futura'],
          },
          { name: 'situacao_atual', type: 'text', max: 2000 },
          { name: 'estrategia', type: 'text', max: 4000 },
          { name: 'fundamento', type: 'text', max: 4000 },
          { name: 'fonte', type: 'text', max: 1000 },
          { name: 'fonte_url', type: 'text', max: 500 },
          { name: 'fonte_consultada_em', type: 'date' },
          { name: 'fonte_vigencia', type: 'text', max: 200 },
          { name: 'requisitos', type: 'text', max: 4000 },
          { name: 'documentos', type: 'text', max: 4000 },
          { name: 'periodo', type: 'text', max: 120 },
          { name: 'memoria', type: 'text', max: 8000 },
          { name: 'economia_estimada', type: 'number' },
          { name: 'investimento', type: 'number' },
          { name: 'custos_adicionais', type: 'number' },
          { name: 'ganho_liquido', type: 'number' },
          {
            name: 'risco_juridico',
            type: 'select',
            maxSelect: 1,
            values: ['baixo', 'medio', 'alto', 'critico'],
          },
          {
            name: 'risco_operacional',
            type: 'select',
            maxSelect: 1,
            values: ['baixo', 'medio', 'alto', 'critico'],
          },
          {
            name: 'confianca',
            type: 'select',
            maxSelect: 1,
            values: ['alta', 'media', 'baixa', 'hipotese'],
          },
          { name: 'pendencias', type: 'text', max: 4000 },
          { name: 'prazo_implementacao', type: 'text', max: 200 },
          {
            name: 'etapa',
            type: 'select',
            maxSelect: 1,
            values: [
              'identificada',
              'em-analise',
              'recomendada',
              'aprovada',
              'implementada',
              'realizada',
              'descartada',
            ],
          },
          {
            name: 'validacao',
            type: 'select',
            maxSelect: 1,
            values: ['pendente', 'aprovada', 'rejeitada'],
          },
          { name: 'validada_por', type: 'text', max: 200 },
          { name: 'validada_em', type: 'date' },
          { name: 'chave_base', type: 'text', max: 200 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_stg_op_cnpj ON stg_oportunidades (cnpj)',
          'CREATE INDEX idx_stg_op_diagnostico ON stg_oportunidades (diagnostico)',
          'CREATE INDEX idx_stg_op_etapa ON stg_oportunidades (etapa)',
        ],
      }),
    )

    // --- biblioteca de fontes oficiais consultadas ---
    app.save(
      new Collection({
        name: 'stg_fontes',
        type: 'base',
        listRule: ABERTO,
        viewRule: ABERTO,
        createRule: ABERTO,
        updateRule: ABERTO,
        deleteRule: ABERTO,
        fields: [
          { name: 'nome', type: 'text', required: true, max: 200 },
          { name: 'orgao', type: 'text', max: 120 },
          { name: 'url', type: 'text', max: 500 },
          {
            name: 'esfera',
            type: 'select',
            maxSelect: 1,
            values: ['federal', 'estadual', 'municipal', 'judicial', 'administrativa'],
          },
          {
            name: 'tipo',
            type: 'select',
            maxSelect: 1,
            values: ['legislacao', 'jurisprudencia', 'consulta', 'convenio', 'informativo'],
          },
          { name: 'escopo', type: 'text', max: 1000 },
          { name: 'consultada_em', type: 'date' },
          {
            name: 'situacao',
            type: 'select',
            maxSelect: 1,
            values: ['a-conferir', 'conferida', 'indisponivel'],
          },
          { name: 'observacao', type: 'text', max: 1000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_stg_fontes_nome ON stg_fontes (nome)'],
      }),
    )

    // --- trilha de auditoria (append-only: sem update, sem delete) ---
    app.save(
      new Collection({
        name: 'stg_eventos',
        type: 'base',
        listRule: EQUIPE,
        viewRule: EQUIPE,
        createRule: ABERTO,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'acao', type: 'text', required: true, max: 80 },
          { name: 'entidade', type: 'text', max: 80 },
          { name: 'entidade_id', type: 'text', max: 60 },
          { name: 'detalhe', type: 'json', maxSize: 500000 },
          { name: 'usuario', type: 'text', max: 200 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_stg_eventos_acao ON stg_eventos (acao)'],
      }),
    )

    // --- semente da configuração: nasce ATIVA, com o ponto de retorno registrado ---
    const cfg = new Record(app.findCollectionByNameOrId('stg_config'))
    cfg.set('chave', 'pacioli_strategic')
    cfg.set('modo', 'ativo')
    cfg.set('baseline_ref', 'af601be')
    cfg.set('baseline_versao', '0.0.37')
    cfg.set('baseline_em', '2026-12-01 09:55:00.000Z')
    cfg.set(
      'aviso',
      'Ponto de retorno: versão 0.0.37 (af601be). Nesta versão o Pacioli tem Painel de indicadores, Planejamento Tributário, Base de estratégias, Inteligência adaptativa, Destinatários, Empresas e Metodologia. Nenhum registro do Pacioli foi alterado pelo Strategic.',
    )
    app.save(cfg)
  },
  (app) => {
    for (const nome of [
      'stg_eventos',
      'stg_fontes',
      'stg_oportunidades',
      'stg_diagnosticos',
      'stg_snapshot',
      'stg_config',
    ]) {
      try {
        app.delete(app.findCollectionByNameOrId(nome))
      } catch (err) {
        // já removida
      }
    }
  },
)
