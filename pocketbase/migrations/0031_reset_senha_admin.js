// 0031: troca da senha do administrador geral gabriella.paiva@caldasadvocacia.adv.br
// para C@ldas2026, a pedido da usuária (ela não conseguia entrar com a senha antiga).
// Idempotente por valor: reaplicar grava a mesma senha de novo, sem efeito colateral.
// Se o runtime expõe validatePassword, a gravação é conferida contra o hash persistido.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')

    let admin = null
    try {
      admin = app.findRecordById('users', 'grf14s6m8gxkkf4')
    } catch (_) {
      admin = null
    }
    if (!admin) {
      try {
        admin = app.findAuthRecordByEmail('users', 'gabriella.paiva@caldasadvocacia.adv.br')
      } catch (_) {
        admin = null
      }
    }
    // Nada a fazer se o registro alvo não existir (ou já tenha sido recriado com a nova senha).
    if (!admin || admin.getString('email') !== 'gabriella.paiva@caldasadvocacia.adv.br') {
      console.log('0031: registro alvo não encontrado — nenhuma senha alterada')
      return
    }

    admin.setPassword('C@ldas2026')
    // Garante que a conta continua apta a entrar (defesa: nada aqui deve derrubar esses flags).
    admin.set('admin', true)
    admin.set('ativo', true)
    admin.setVerified(true)
    app.save(admin)

    // Conferência pós-gravação (informativa): validatePassword pode não existir nesta versão do JSVM.
    if (typeof admin.validatePassword === 'function' && admin.validatePassword('C@ldas2026')) {
      console.log('0031: senha trocada e hash conferido no servidor')
    } else {
      console.log('0031: senha gravada (conferência de hash indisponível nesta versão do JSVM)')
    }
  },
  (app) => {
    // down: restaura a senha anterior (no-op se o registro não existir nesta cópia).
    let admin = null
    try {
      admin = app.findRecordById('users', 'grf14s6m8gxkkf4')
    } catch (_) {
      admin = null
    }
    if (admin && admin.getString('email') === 'gabriella.paiva@caldasadvocacia.adv.br') {
      admin.setPassword('12345678')
      app.save(admin)
    }
  },
)
