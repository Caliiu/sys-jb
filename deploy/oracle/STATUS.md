# Estado da implantação Oracle

- VPS: `152.67.52.26`, Ubuntu 22.04.5, Node 22.23.5, pnpm 10.34.5.
- Aplicativo: https://milhardasorte.online/login
- Painel: https://admin.fenixigaming.tech/login
- Release inicial: `/srv/sysjb/releases/initial`; link `/srv/sysjb/current`.
- API e web: systemd `sysjb-api` e `sysjb-web`, usuário sem login `sysjb`.
- Banco: Compose `--project-name sysjb`, PostgreSQL 17.6, porta `127.0.0.1:5433`.
- API/web escutam somente em `127.0.0.1:4000` e `127.0.0.1:3000`.
- 86 migrations aplicadas; banca `milhar-da-sorte`, sem dados fictícios.
- Sorteios desativados, saques e provedores externos desativados até homologação.
- TLS Let's Encrypt para ambos os nomes; Certbot e hook de reload do Nginx configurados.
- Nginx confia no IP encaminhado somente pelas faixas oficiais Cloudflare.
- Backup local inicial verificado; timer diário `sysjb-backup.timer` habilitado.
- `.env` completo e `/etc/sysjb/runtime.env` são somente root; runtime não recebe credenciais migradoras.

## Etapas restantes

1. Carlos cadastrar o MFA do operador em terminal próprio, sem enviar o segredo no chat.
2. Configurar destino externo criptografado dos backups e monitoramento externo.
3. Validar SSL Full (strict) na Cloudflare e as integrações reais antes de ativar vendas/movimentação.

Não há senhas, chaves privadas ou segredos neste arquivo. Não usar o banco de produção em testes de integração.
