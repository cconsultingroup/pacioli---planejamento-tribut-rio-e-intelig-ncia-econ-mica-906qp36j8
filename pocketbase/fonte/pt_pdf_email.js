// Envio do PDF da análise completa por e-mail — Pacioli Planejamento Tributário. v1
//   POST /backend/v1/pt/enviar-pdf/{id} — recebe { arquivo: base64, nomeArquivo },
//   valida a assinatura %PDF e o tamanho, e envia como ANEXO para o e-mail da
//   CONTA LOGADA (e.auth.email) — nunca um destinatário vindo do cliente.
// Registra o resultado na coleção pt_envios. Sem SMTP configurado responde 503
// amigável e registra 'falhou'. Autocontido (não usa planejamento-lib.js):
// mantenha pocketbase/fonte/pt_pdf_email.js e pocketbase/hooks/pt_pdf_email.js idênticos.
routerAdd(
  'POST',
  '/backend/v1/pt/enviar-pdf/{id}',
  (e) => {
    if (!e.auth) return e.json(401, { erro: 'Sessão expirada.' })
    const email = String(e.auth.email() || '')
    if (!email) return e.json(422, { erro: 'Sua conta não tem e-mail cadastrado.' })

    let plano
    try {
      plano = $app.findRecordById('pt_planejamentos', e.request.pathValue('id'))
    } catch (err) {
      return e.json(404, { erro: 'Planejamento não encontrado.' })
    }

    let b = {}
    try {
      b = e.requestInfo().body || {}
    } catch (err) {
      b = {}
    }
    const b64 = String(b.arquivo || '').replace(/\s+/g, '')
    const nomeArquivo = String(b.nomeArquivo || 'analise.pdf')
      .replace(/[^A-Za-z0-9 ._()-]/g, '_')
      .slice(0, 120)
    const MAX = 15 * 1024 * 1024 // base64 do PDF; PDF em si limitado a ~11 MB
    if (!b64) return e.json(422, { erro: 'PDF não recebido.' })
    if (b64.length > MAX) return e.json(413, { erro: 'PDF muito grande para envio por e-mail.' })

    let bytes = []
    try {
      bytes = $security.decodeBase64(b64)
    } catch (err) {
      return e.json(422, { erro: 'PDF inválido (base64 ilegível).' })
    }
    if (!bytes || bytes.length < 8) return e.json(422, { erro: 'PDF inválido (vazio).' })
    // assinatura %PDF
    const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4])
    if (sig !== '%PDF-') return e.json(422, { erro: 'O arquivo recebido não é um PDF válido.' })

    const s = $app.settings()
    const smtpOk = !!(s.smtp && s.smtp.enabled && s.smtp.host)
    const nome = plano.getString('nome') || 'planejamento'
    const assunto = 'Análise completa — ' + nome
    const html =
      '<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1f2937">' +
      '<h2 style="margin:0 0 8px;font-size:18px">Sua análise está pronta</h2>' +
      '<p style="margin:0 0 12px;color:#4b5563">Segue em anexo o PDF com a análise completa do planejamento tributário da <strong>' +
      nome +
      '</strong>: identificação da empresa, período, premissas, situação atual, comparativo de regimes, estratégias avaliadas, projeção e plano de implementação.</p>' +
      '<p style="margin:12px 0 0;color:#6b7280;font-size:12px">Documento confidencial · Equipe C Cont · C Consulting Group</p>' +
      '</div>'

    const registrar = (status, detalhe) => {
      try {
        const re = new Record($app.findCollectionByNameOrId('pt_envios'))
        re.set('destinatario', email)
        re.set('email', email)
        re.set('relatorio', 'analise-completa-pdf')
        re.set('assunto', assunto)
        re.set('status', status)
        re.set('detalhe', String(detalhe || '').slice(0, 1900))
        $app.save(re)
      } catch (err) {
        // registro de auditoria nunca derruba a resposta
        console.log(
          'pt_pdf_email: falha ao registrar em pt_envios: ' + ((err && err.message) || err),
        )
      }
    }

    if (!smtpOk) {
      registrar('falhou', 'Serviço de e-mail (SMTP) não configurado no servidor.')
      return e.json(503, {
        erro: 'O envio por e-mail está indisponível agora (servidor sem SMTP configurado). Sua análise está salva: gere o relatório executivo (PDF) na aba de relatórios e envie-o manualmente.',
      })
    }

    let reader = null
    try {
      const file = $filesystem.fileFromBytes(bytes, nomeArquivo)
      reader = file.reader.open()
      const attachments = {}
      attachments[nomeArquivo] = reader
      const msg = new MailerMessage({
        from: {
          address: s.meta.senderAddress,
          name: s.meta.senderName || 'C Cont Planejamento',
        },
        to: [{ address: email }],
        subject: assunto,
        html: html,
        attachments: attachments,
      })
      $app.newMailClient().send(msg)
      registrar('enviado', 'Anexo: ' + nomeArquivo + ' (' + bytes.length + ' bytes)')
      return e.json(200, { ok: true, email: email })
    } catch (err) {
      const det = (err && err.message) || String(err)
      registrar('falhou', det)
      return e.json(502, { erro: 'Não foi possível enviar o e-mail: ' + det })
    } finally {
      try {
        if (reader) reader.close()
      } catch (err) {}
    }
  },
  $apis.requireAuth(),
)
