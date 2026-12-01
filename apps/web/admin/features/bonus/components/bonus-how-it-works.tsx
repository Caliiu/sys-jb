import { CircleHelp } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';

/** Regras do bônus de recarga, na ordem em que o operador precisa delas. */
const RULES: ReadonlyArray<{ title: string; text: string }> = [
  {
    title: 'Um bônus por recarga',
    text: 'Entre as regras ativas e elegíveis, vale só o maior bônus. As regras não se somam.',
  },
  {
    title: 'Recargas elegíveis',
    text: 'Só recargas de Loterias pagas, a partir da recarga mínima. Recargas do cassino não recebem bônus.',
  },
  {
    title: 'Cálculo',
    text: 'Percentual da recarga, arredondado para baixo no centavo e limitado ao teto da regra.',
  },
  {
    title: 'Dia e horário',
    text: 'A primeira recarga do dia e o dia de Federal seguem a data do pagamento, no horário de Brasília. Os dias de Federal vêm do cadastro de sorteios, com feriados e sorteios extras.',
  },
  {
    title: 'Pagamento por outro titular',
    text: 'O bônus só é creditado depois da liberação do Gerente.',
  },
  {
    title: 'Uso do bônus',
    text: 'É gasto primeiro nas apostas de Loterias e Fazendinha, nunca no cassino. Não pode ser sacado e não expira; os ganhos entram normalmente em Prêmios.',
  },
  {
    title: 'Comissões',
    text: 'Indicação e promotor recebem comissão só sobre a parte da aposta paga com dinheiro (Saldo e Prêmios), nunca sobre o bônus.',
  },
  {
    title: 'Pausar uma regra',
    text: 'Desligar o interruptor mantém o percentual e o teto salvos para quando ela voltar.',
  },
];

/** "Como funciona" do bônus de recarga (adaptado do diálogo do painel antigo). */
export function BonusHowItWorks() {
  return (
    <Card role="region" aria-labelledby="bonus-how-title">
      <CardHeader>
        <CardTitle id="bonus-how-title" className="flex items-center gap-2">
          <CircleHelp className="size-4" /> Como funciona
        </CardTitle>
        <CardDescription>Regras do bônus de recarga para o jogador.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-x-8 gap-y-3 text-sm md:grid-cols-2">
          {RULES.map(({ title, text }, index) => (
            <li key={title} className="flex gap-3">
              <span
                aria-hidden
                className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold"
              >
                {index + 1}
              </span>
              <div>
                <p className="font-medium">{title}</p>
                <p className="text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
