'use client';

import {
  DEFAULT_HOME_LAYOUT,
  type HomeBlockId,
  type HomeLayout,
  type HomeLayoutBlock,
  type HomeLayoutCard,
  homeBlockLabel,
  homeCardLabel,
} from '@sysjb/contracts';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type DragEvent, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { saveHomeLayoutAction } from '@/app/admin/actions';
import { Alert, AlertDescription } from '@/admin/components/ui/alert';
import { Button } from '@/admin/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/components/ui/card';
import { Switch } from '@/admin/components/ui/switch';
import { cn } from '@/admin/lib/utils';
import { ADMIN_ROUTES } from '@/lib/admin/admin-routes';
import { brandStyle } from '@/lib/brand-style';

/** Cópia da lista com o item de `from` levado para `to` (fora dos limites: a mesma lista). */
export function move<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

const sameLayout = (a: HomeLayout, b: HomeLayout) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Lista reordenável: arrastar (mouse) ou ↑/↓ (teclado e toque). `group` separa as listas: um card só pode ser solto na
 * lista do próprio bloco, e um bloco só entre blocos.
 */
function useDragList(group: string, onMove: (from: number, to: number) => void) {
  const [over, setOver] = useState<number | null>(null);
  const rowProps = (index: number, enabled: boolean) =>
    enabled
      ? {
          draggable: true,
          onDragStart: (event: DragEvent<HTMLElement>) => {
            event.stopPropagation();
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', `${group}:${index}`);
          },
          onDragOver: (event: DragEvent<HTMLElement>) => {
            event.preventDefault();
            event.stopPropagation();
            if (over !== index) setOver(index);
          },
          onDragLeave: (event: DragEvent<HTMLElement>) => {
            // Passar por cima de um filho da linha não conta como sair dela.
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
          },
          onDrop: (event: DragEvent<HTMLElement>) => {
            event.preventDefault();
            event.stopPropagation();
            setOver(null);
            const [fromGroup, fromIndex] = event.dataTransfer.getData('text/plain').split(':');
            if (fromGroup === group && fromIndex !== undefined) onMove(Number(fromIndex), index);
          },
          onDragEnd: () => setOver(null),
        }
      : {};
  return { over, rowProps };
}

function MoveButtons({
  label,
  index,
  count,
  disabled,
  onMove,
}: {
  label: string;
  index: number;
  count: number;
  disabled: boolean;
  onMove: (to: number) => void;
}) {
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label={`Subir ${label}`}
        disabled={disabled || index === 0}
        onClick={() => onMove(index - 1)}
      >
        <ArrowUp />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7"
        aria-label={`Descer ${label}`}
        disabled={disabled || index === count - 1}
        onClick={() => onMove(index + 1)}
      >
        <ArrowDown />
      </Button>
    </>
  );
}

function CardList({
  block,
  editable,
  pending,
  onChange,
}: {
  block: HomeLayoutBlock;
  editable: boolean;
  pending: boolean;
  onChange: (cards: HomeLayoutCard[]) => void;
}) {
  const drag = useDragList(block.id, (from, to) => onChange(move(block.cards, from, to)));
  return (
    <ul aria-label={`Cards de ${homeBlockLabel(block.id)}`} className="mt-2 flex flex-col gap-1.5 ps-9">
      {block.cards.map((card, i) => {
        const label = homeCardLabel(block.id, card.id);
        return (
          <li
            key={card.id}
            {...drag.rowProps(i, editable && !pending)}
            className={cn(
              'flex items-center gap-2 rounded-md border bg-muted/40 px-2 py-1.5',
              drag.over === i ? 'border-primary' : 'border-transparent',
            )}
          >
            {editable && <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground" aria-hidden />}
            <span className={cn('flex-1 text-sm', !card.visible && 'text-muted-foreground line-through')}>{label}</span>
            {editable && (
              <MoveButtons
                label={label}
                index={i}
                count={block.cards.length}
                disabled={pending}
                onMove={(to) => onChange(move(block.cards, i, to))}
              />
            )}
            <Switch
              aria-label={`Mostrar ${label}`}
              checked={card.visible}
              disabled={!editable || pending}
              onCheckedChange={(visible) =>
                onChange(block.cards.map((c) => (c.id === card.id ? { ...c, visible } : c)))
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

/** Cor de fundo de cada card na miniatura (a mesma do app). */
const MINI_COLOR: Record<string, string> = {
  loterias: 'bg-brand-primary',
  fazendinha: 'bg-brand-green',
  raspadinha: 'bg-brand-purple',
  bingo: 'bg-brand-primary',
};

/** Bloco na pré-visualização: só os cards visíveis, na ordem escolhida. Sem nenhum card visível, some. */
function PreviewBlock({ block }: { block: HomeLayoutBlock }) {
  const cards = block.cards.filter((card) => card.visible);
  switch (block.id) {
    case 'draw':
      return (
        <div className="rounded-md bg-brand-primary px-2 py-1.5 text-[6.5px] font-bold text-white">PRÓXIMO SORTEIO</div>
      );
    case 'casino':
      return (
        <div className="flex h-10 items-center rounded-md bg-gradient-to-r from-brand-purpleDark to-brand-purple px-2 font-display text-[8px] text-white">
          CASSINO
        </div>
      );
    case 'support':
      return <div className="rounded-md bg-brand-teal px-2 py-1.5 text-[6.5px] font-bold text-white">ATENDIMENTO</div>;
    case 'utility':
      if (cards.length === 0) return null;
      return (
        <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${cards.length}, minmax(0, 1fr))` }}>
          {cards.map((card) => (
            <div
              key={card.id}
              className="flex h-7 items-center justify-center rounded-md bg-brand-primary text-[5.5px] font-semibold text-white"
            >
              {homeCardLabel(block.id, card.id)}
            </div>
          ))}
        </div>
      );
    case 'primary':
    case 'games':
      if (cards.length === 0) return null;
      return (
        <div className="grid grid-cols-2 gap-1">
          {cards.map((card) => (
            <div
              key={card.id}
              className={cn(
                'flex h-12 items-end rounded-md p-1 font-display text-[6.5px] text-white',
                MINI_COLOR[card.id] ?? 'bg-brand-primary',
                cards.length === 1 && 'col-span-2',
              )}
            >
              {homeCardLabel(block.id, card.id).toUpperCase()}
            </div>
          ))}
        </div>
      );
  }
}

/** O início do app com o layout da tela. Simula a tela do jogador, por isso usa as cores da banca. */
function HomePreview({ layout, colors }: { layout: HomeLayout; colors: HomeLayoutColors }) {
  return (
    <figure data-testid="home-layout-preview" className="mx-auto w-full max-w-[200px]">
      <div
        aria-hidden
        style={brandStyle(colors)}
        className="flex aspect-[9/19] flex-col gap-1 overflow-hidden rounded-[24px] border-[5px] border-foreground bg-[#EDEDED] font-body shadow-md"
      >
        <div className="bg-brand-primary px-2 py-2 text-[6.5px] font-semibold text-white">Olá, Jogador</div>
        <div className="mx-1 rounded-md bg-white p-1.5">
          <div className="h-1.5 w-8 rounded bg-gray-200" />
          <div className="mt-1 h-2.5 w-14 rounded bg-gray-300" />
        </div>
        <div className="flex flex-col gap-1 px-1">
          {layout.blocks
            .filter((block) => block.visible)
            .map((block) => (
              <div key={block.id} data-block={block.id}>
                <PreviewBlock block={block} />
              </div>
            ))}
        </div>
      </div>
      <figcaption className="mt-2 text-center text-xs text-muted-foreground">Pré-visualização do início</figcaption>
    </figure>
  );
}

export type HomeLayoutColors = { primaryColor: string; secondaryColor: string };

type HomeLayoutFormProps = {
  layout: HomeLayout;
  /** `branding.manage`: altera; sem ela, só consulta. */
  canManage: boolean;
  /** Cores da banca, para a pré-visualização. */
  colors: HomeLayoutColors;
};

/**
 * Aba Cards do início: ordem dos blocos, ordem dos cards dentro de cada bloco e o que aparece no início do app do
 * jogador. Os cards não mudam de bloco. Vale na hora para os jogadores; tudo é auditado.
 */
export function HomeLayoutFormCard({ layout: initial, canManage, colors }: HomeLayoutFormProps) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [layout, setLayout] = useState(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = !sameLayout(layout, saved);
  const isDefault = sameLayout(layout, DEFAULT_HOME_LAYOUT);

  const setBlocks = (blocks: HomeLayoutBlock[]) => {
    setMessage(null);
    setLayout({ blocks });
  };
  const updateBlock = (id: HomeBlockId, patch: Partial<HomeLayoutBlock>) =>
    setBlocks(layout.blocks.map((block) => (block.id === id ? { ...block, ...patch } : block)));
  const drag = useDragList('blocks', (from, to) => setBlocks(move(layout.blocks, from, to)));

  const save = () => {
    startTransition(async () => {
      const result = await saveHomeLayoutAction(layout);
      if (!result.ok) {
        if (result.code === 'SESSION_INVALID') router.replace(ADMIN_ROUTES.login);
        setMessage(result.message);
        return;
      }
      setSaved(result.data);
      setLayout(result.data);
      toast.success('Cards do início salvos. Os jogadores já veem a nova ordem.');
      router.refresh();
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
      <Card role="group" aria-label="Cards do início">
        <CardHeader>
          <CardTitle>Cards do início</CardTitle>
          <CardDescription>
            {canManage
              ? 'Arraste pela alça ou use as setas para mudar a ordem. O interruptor mostra ou esconde o bloco (ou o card) no início do app do jogador.'
              : 'Ordem e visibilidade dos blocos e cards no início do app do jogador.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!canManage && (
            <p className="text-sm text-muted-foreground">Somente consulta: seu perfil não altera os cards do início.</p>
          )}
          <ol aria-label="Blocos do início" className="flex flex-col gap-2">
            {layout.blocks.map((block, i) => {
              const label = homeBlockLabel(block.id);
              return (
                <li
                  key={block.id}
                  {...drag.rowProps(i, canManage && !pending)}
                  className={cn('rounded-md border p-3', drag.over === i && 'border-primary bg-muted/40')}
                >
                  <div className="flex items-center gap-2">
                    {canManage && (
                      <GripVertical className="size-5 shrink-0 cursor-grab text-muted-foreground" aria-hidden />
                    )}
                    <span className="w-5 text-center text-xs font-medium text-muted-foreground tabular-nums">
                      {i + 1}
                    </span>
                    <span
                      className={cn(
                        'flex-1 text-sm font-medium',
                        !block.visible && 'text-muted-foreground line-through',
                      )}
                    >
                      {label}
                    </span>
                    {canManage && (
                      <MoveButtons
                        label={label}
                        index={i}
                        count={layout.blocks.length}
                        disabled={pending}
                        onMove={(to) => setBlocks(move(layout.blocks, i, to))}
                      />
                    )}
                    <Switch
                      aria-label={`Mostrar ${label}`}
                      checked={block.visible}
                      disabled={!canManage || pending}
                      onCheckedChange={(visible) => updateBlock(block.id, { visible })}
                    />
                  </div>
                  {block.cards.length > 0 && block.visible && (
                    <CardList
                      block={block}
                      editable={canManage}
                      pending={pending}
                      onChange={(cards) => updateBlock(block.id, { cards })}
                    />
                  )}
                </li>
              );
            })}
          </ol>

          {message && (
            <Alert variant="destructive">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}

          {canManage && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBlocks(DEFAULT_HOME_LAYOUT.blocks)}
                disabled={pending || isDefault}
              >
                Restaurar ordem padrão
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setBlocks(saved.blocks)}
                disabled={pending || !dirty}
              >
                Descartar alterações
              </Button>
              <Button type="button" onClick={save} disabled={pending || !dirty}>
                {pending ? 'Salvando…' : 'Salvar cards do início'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="h-fit lg:sticky lg:top-20">
        <CardHeader>
          <CardTitle>Como o jogador vê</CardTitle>
          <CardDescription>Só os blocos e cards visíveis, na ordem da lista.</CardDescription>
        </CardHeader>
        <CardContent>
          <HomePreview layout={layout} colors={colors} />
        </CardContent>
      </Card>
    </div>
  );
}
