// 0030: e-mail de VERIFICAÇÃO de conta aponta para a página do próprio app (/confirmar-email),
// e não para o painel do PocketBase (mesmo padrão da migração 0025, de redefinição de senha).
// {APP_URL} é a URL do aplicativo configurada no backend (Settings > Application URL).
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    users.verificationTemplate = {
      subject: 'Confirme seu e-mail · Pacioli',
      body: `<p>Olá,</p>
<p>Obrigado por se cadastrar no Pacioli. Confirme o seu e-mail para ativar o seu acesso.</p>
<p>
  <a class="btn" href="{APP_URL}/confirmar-email?token={TOKEN}" target="_blank" rel="noopener">Confirmar e-mail</a>
</p>
<p>Se o botão não funcionar, copie e cole este endereço no navegador:<br/>{APP_URL}/confirmar-email?token={TOKEN}</p>
<p><i>Se você não se cadastrou no Pacioli, ignore este e-mail.</i></p>
<p>Equipe Pacioli</p>`,
    }
    app.save(users)
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users')
    users.verificationTemplate = {
      subject: 'Verify your {APP_NAME} email',
      body: `<p>Hello,</p>
<p>Thank you for joining us at {APP_NAME}.</p>
<p>Click on the button below to verify your email address.</p>
<p>
  <a class="btn" href="{APP_URL}/_/#/auth/confirm-verification/{TOKEN}" target="_blank" rel="noopener">Verify</a>
</p>
<p><i>If you didn't recently register, please ignore this email.</i></p>
<p>
  Thanks,<br/>
  {APP_NAME} team
</p>`,
    }
    app.save(users)
  },
)
