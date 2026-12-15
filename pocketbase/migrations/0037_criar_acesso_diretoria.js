// 0037: cria o acesso de diretoria para thamyres.caldas@cconsultingroup.com.br
// na coleção users, pelo mesmo padrão dos usuários existentes:
//   admin=false (não é administradora — a página Usuários não aparece para ela)
//   ativo=true, verified=true (pode entrar sem bloqueio de confirmação de e-mail)
// Idempotente por e-mail: se o usuário já existe, apenas ajusta ativo/verified/admin
// e redefine a senha provisória. A senha é provisória: a troca de primeira senha
// é feita pela própria usuária em "Alterar a minha senha" ou no fluxo "Esqueci minha senha".
migrate(
  (app) => {
    const EMAIL = 'thamyres.caldas@cconsultingroup.com.br'
    const SENHA_PROVISORIA = 'Thamyres@2026'
    const users = app.findCollectionByNameOrId('users')

    let u = null
    try {
      u = app.findAuthRecordByEmail('users', EMAIL)
    } catch (_) {
      u = null
    }

    if (!u) {
      u = new Record(users)
      u.setEmail(EMAIL)
      u.set('name', 'Thamyres Caldas')
      u.set('admin', false)
      u.set('ativo', true)
      u.setVerified(true)
      console.log('0037: usuário de diretoria criado')
    } else {
      // Ajuste defensivo: garante os flags pedidos mesmo se o registro já existia.
      u.set('admin', false)
      u.set('ativo', true)
      u.setVerified(true)
      console.log('0037: usuário já existia — flags ajustados e senha provisória redefinida')
    }

    u.setPassword(SENHA_PROVISORIA)
    app.save(u)

    // Prova server-side de que a senha provisória autentica contra o hash persistido.
    if (typeof u.validatePassword === 'function' && u.validatePassword(SENHA_PROVISORIA)) {
      console.log('0037: hash conferido no servidor — senha provisória autentica')
    } else {
      throw new Error('0037: falha na conferência do hash da senha provisória')
    }
  },
  (app) => {
    // down: remove o acesso criado por esta migração (no-op se não existir nesta cópia).
    try {
      const u = app.findAuthRecordByEmail('users', 'thamyres.caldas@cconsultingroup.com.br')
      if (u && u.getString('name') === 'Thamyres Caldas') app.delete(u)
    } catch (_) {}
  },
)
