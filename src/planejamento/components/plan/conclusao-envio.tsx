// Conclusão do planejamento: gera o PDF da análise completa e envia por e-mail
// para a conta logada (rota /backend/v1/pt/enviar-pdf/{id}, SMTP do PocketBase).
// Falha de envio vira aviso amigável — nunca quebra o fluxo.
import { useState } from 'react'
import { MailCheck, Send } from 'lucide-react'
import { Button } from '@/planejamento/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/planejamento/ui/card'
import { Aviso } from '@/planejamento/components/comuns'
import { logado } from '@/planejamento/lib/dados'
import { pb } from '@/lib/pocketbase/client'
import { enviarPdfAnalise } from '@/planejamento/lib/pdf-analise'
import type { Estrategia, Planejamento } from '@/planejamento/lib/tipos'

export function ConclusaoEnvio({
  pl,
  mapa,
  salvarAntes,
}: {
  pl: Planejamento
  mapa: Map<number, Estrategia>
  salvarAntes: () => Promise<void>
}) {
  const [ocupado, setOcupado] = useState(false)
  const [ok, setOk] = useState('')
  const [erro, setErro] = useState('')

  const email = logado() && pb.authStore.record ? String(pb.authStore.record.email || '') : ''

  async function concluir() {
    setOcupado(true)
    setOk('')
    setErro('')
    try {
      await salvarAntes() // garante que o PDF sai com os últimos dados salvos
      const r = await enviarPdfAnalise(pl, mapa)
      setOk(
        `Análise completa gerada e enviada para ${r.email}. Verifique a caixa de entrada (e o spam).`,
      )
    } catch (e) {
      const msg = (e as Error).message || 'Falha desconhecida no envio.'
      setErro(
        /smtp|indispon/i.test(msg)
          ? 'O envio por e-mail está indisponível agora (servidor sem SMTP configurado). Sua análise não foi perdida: gere o relatório executivo (PDF) abaixo e envie-o manualmente.'
          : `Não foi possível enviar a análise por e-mail: ${msg} Sua análise está salva; você pode tentar novamente ou gerar o relatório executivo (PDF) abaixo.`,
      )
    } finally {
      setOcupado(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Concluir e receber a análise por e-mail</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Ao concluir, o sistema gera o PDF da análise completa deste planejamento — empresa,
          situação atual, comparativo de regimes, estratégias, projeção 2026–2033 e plano de
          implementação — e envia para o e-mail da sua conta.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={concluir} disabled={ocupado || !email}>
            <Send /> {ocupado ? 'Gerando e enviando…' : 'Concluir e enviar por e-mail'}
          </Button>
        </div>
        {!email && (
          <p className="text-xs text-muted-foreground">
            Sua conta não tem e-mail cadastrado; o envio automático fica indisponível.
          </p>
        )}
        {erro && <Aviso tom="risco">{erro}</Aviso>}
        {ok && (
          <Aviso tom="info">
            <span className="inline-flex items-center gap-1">
              <MailCheck className="size-4" /> {ok}
            </span>
          </Aviso>
        )}
      </CardContent>
    </Card>
  )
}
