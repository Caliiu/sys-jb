/**
 * Rotas do painel administrativo (fonte única para links, redirecionamentos e navegação). São os caminhos
 * do host do painel (admin.<domínio>): o rewrite do next.config acrescenta o prefixo /admin por baixo.
 */
export const ADMIN_ROUTES = {
  login: '/login',
  home: '/',
  // Operação
  users: '/usuarios',
  /** Unidades: configurações de cada apostador (região, comissão, cotação, brinde, limite) e o Milhar Brinde da banca. */
  units: '/unidades',
  unitFinance: '/financeiro',
  regions: '/regioes',
  /** PDF da lista de unidades com os filtros da URL (rota, não página). */
  unitsPdf: '/unidades/pdf',
  user: (id: string) => `/usuarios/${id}`,
  /** CSV da lista de apostadores (rota, não página). */
  usersExport: '/usuarios/exportar',
  tickets: '/bilhetes',
  /** PDF das pules registradas com os filtros da URL (rota, não página). */
  ticketsPdf: '/bilhetes/pdf',
  prizes: '/premios',
  /** PDF das pules premiadas com os filtros da URL (rota, não página). */
  prizesPdf: '/premios/pdf',
  operationSummary: '/resumo-operacao',
  // Relatórios
  generalReport: '/relatorios/geral',
  /** Movimento geral: por região (sintético) ou por unidade (analítico). */
  movementReport: '/relatorios/movimento-geral',
  /** PDF do movimento geral com os filtros da URL (rota, não página). */
  movementReportPdf: '/relatorios/movimento-geral/pdf',
  casinoGeneralReport: '/relatorios/cassino/geral',
  casinoClosingReport: '/relatorios/cassino/fechamento',
  salesByDrawReport: '/relatorios/loterias/vendas-por-extracao',
  // Carteira
  /** Recargas (depósitos Pix). */
  deposits: '/depositos',
  /** PDF e CSV das recargas com os filtros da URL (rotas, não páginas). */
  depositsPdf: '/depositos/pdf',
  depositsCsv: '/depositos/exportar',
  statement: '/extrato',
  withdrawals: '/saques',
  /** PDF e CSV dos saques com os filtros da URL (rotas, não páginas). */
  withdrawalsPdf: '/saques/pdf',
  withdrawalsCsv: '/saques/exportar',
  // CRM
  inactivePlayers: '/crm/inativos',
  neverDeposited: '/crm/nunca-depositantes',
  // Configurações
  billingGroups: '/configuracoes/grupos-cobranca',
  routes: '/configuracoes/rotas',
  sections: '/configuracoes/secoes',
  quotes: '/cotacoes',
  /** Bônus de recarga de Loterias (as 3 regras, o teto de cada uma e a recarga mínima). Antes, /personalizacao/bonus. */
  bonus: '/configuracoes/bonus',
  /** Loterias (sorteios/extrações da banca) e as exceções de data. Antes, /sorteios. */
  draws: '/configuracoes/loterias',
  /** Concursos da Caixa (Quininha, Seninha e Super15): resultados, lançamento manual e cancelamento de concurso. */
  caixa: '/configuracoes/concursos-caixa',
  /** Mural: avisos com imagem que o jogador vê ao abrir o app. Antes, /mural. */
  murals: '/configuracoes/mural',
  /** Imagem do mural (a versão muda a cada alteração, para o navegador não usar a do cache). */
  muralImage: (id: string, version: string) =>
    `/configuracoes/mural/${encodeURIComponent(id)}/imagem?v=${encodeURIComponent(version)}`,
  /**
   * Personalização, com as abas na URL (?aba=). Sem aba, abre a primeira que o perfil pode ver. Antes, /personalizacao,
   * /personalizacao/cards-inicio e /personalizacao/valores.
   */
  personalization: '/configuracoes/personalizacao',
  /** Aba Identidade visual: nome, logo, cores, barra de convite e WhatsApp do suporte. */
  branding: '/configuracoes/personalizacao?aba=identidade-visual',
  /** Aba Cards do início: ordem e visibilidade dos blocos e cards do início do app do jogador. */
  homeLayout: '/configuracoes/personalizacao?aba=cards-inicio',
  /** Aba Valores: % do "Indique e ganhe" da banca. */
  values: '/configuracoes/personalizacao?aba=valores',
  /** Gateway de pagamento (credenciais e o gateway ativo da banca) e os limites de saque. Antes, /configuracoes/pagamentos. */
  payments: '/configuracoes/gateway-pagamento',
  // Administração (rodapé do menu)
  operators: '/operadores',
  audit: '/auditoria',
} as const;
