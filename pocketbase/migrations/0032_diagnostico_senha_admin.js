// 0032: diagnóstico — prova no servidor que o hash persistido do administrador geral
// aceita a senha nova e não aceita mais a antiga. No-op em cópias sem o registro.
migrate(
  (app) => {
    let admin = null
    try {
      admin = app.findAuthRecordByEmail('users', 'gabriella.paiva@caldasadvocacia.adv.br')
    } catch (_) {
      console.log('0032: administrador geral não existe nesta cópia — nada a verificar')
      return
    }
    if (typeof admin.validatePassword !== 'function') {
      throw new Error('0032: validatePassword indisponível nesta versão do JSVM')
    }
    if (!admin.validatePassword('C@ldas2026')) {
      throw new Error('0032: o hash persistido NÃO aceita a senha nova')
    }
    if (admin.validatePassword('12345678')) {
      throw new Error('0032: o hash persistido AINDA aceita a senha antiga')
    }
    console.log('0032: OK — senha nova aceita, senha antiga rejeitada pelo hash persistido')
  },
  (app) => {},
)
