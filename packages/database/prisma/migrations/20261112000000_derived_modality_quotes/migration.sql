-- ---------------------------------------------------------------------------
-- Cotação própria das modalidades derivadas do Tradicional (tabela de pagamentos oficial): CINV, CE e CINVE
-- (antes pagavam pela CENTENA), MINV (pela MILHAR), DE e DM (pela DEZENA). O padrão novo vem de
-- @sysjb/contracts (TRADITIONAL_QUOTE_MODALITIES) e vale onde a tabela não tem linha salva.
--
-- Escolha: a tabela que já mudou a cotação da base continua pagando o mesmo nas derivadas — cada derivada sem
-- linha recebe o valor salvo da base (inclusive 0 = desligada). Sem isso, a banca que mudou a CENTENA para 700
-- passaria a vender CENTENA INVERTIDA a 800 sem ninguém mexer no painel. Tabela sem linha da base: nada muda (o
-- padrão das derivadas é igual ao da base). MILHAR E CENTENA (MC) não entra: o item dela só liga/desliga e o
-- padrão é desligado, como na tabela oficial.
--
-- Idempotente: linha já existente (ON CONFLICT) fica como está. Pules antigos não mudam (a cotação fica gravada
-- no item).
-- ---------------------------------------------------------------------------
ALTER TABLE "traditional_quotes" NO FORCE ROW LEVEL SECURITY;

INSERT INTO "traditional_quotes" ("tenant_id", "quote_table_id", "modality", "prize_cents")
SELECT q."tenant_id", q."quote_table_id", d.modality, q."prize_cents"
  FROM "traditional_quotes" q
  JOIN (VALUES
    ('centena', 'centena_invertida'),
    ('centena', 'centena_esquerda'),
    ('centena', 'centena_inv_esq'),
    ('milhar',  'milhar_invertida'),
    ('dezena',  'dezena_esq'),
    ('dezena',  'dezena_meio')
  ) AS d(base, modality) ON d.base = q."modality"
ON CONFLICT ("tenant_id", "quote_table_id", "modality") DO NOTHING;

ALTER TABLE "traditional_quotes" FORCE ROW LEVEL SECURITY;
