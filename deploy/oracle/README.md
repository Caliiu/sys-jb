# Implantação Oracle Ubuntu 22.04

Aplicativo: `milhardasorte.online`. Painel: `admin.fenixigaming.tech`.
Release em `/srv/sysjb/current`; serviço sem login `sysjb`; Node em `/usr/local/bin/node`.

1. Instale/build a release e gere o `.env` novo de produção antes de criar o banco. Não envie o `.env` local.
   Configure `API_HOST=127.0.0.1`, `API_TRUST_PROXY=false`, `WEB_TRUSTED_PROXY_HOPS=1`,
   `WEB_ADMIN_HOSTNAME=admin.fenixigaming.tech` e as chaves dos dois hosts.
2. Mantenha código sem escrita pelo runtime: `root:sysjb`, diretórios `0750`, arquivos legíveis pelo grupo.
   `.env` fica `root:root 0600`. Crie `/etc/sysjb/runtime.env` (`root:root 0600`) com as variáveis de runtime,
   excluindo `POSTGRES_SUPERUSER_PASSWORD`, `SYSJB_MIGRATOR_PASSWORD`, `SYSJB_APP_PASSWORD`,
   `DATABASE_MIGRATOR_URL`, `TEST_DATABASE_MIGRATOR_URL` e `TEST_DATABASE_URL`. O systemd lê esse arquivo como root;
   o processo recebe somente as variáveis necessárias. Crie `apps/web/.next/cache` com dono `sysjb:sysjb`.
   Aplique a mesma restrição aos diretórios de releases e ao destino do link `current`.
3. Use sempre `docker compose --project-name sysjb --project-directory /srv/sysjb/current ...` para manter
   o volume estável entre releases. PostgreSQL publica somente em `127.0.0.1:5433`.
   Aplique migrations e crie apenas a banca real; não execute o seed de desenvolvimento.
4. Copie os dois `.service` para `/etc/systemd/system/`, execute `systemd-analyze verify` e
   `systemctl daemon-reload`. Inicie API/web; valide `/health` e os dois hosts em `127.0.0.1:3000`.
5. Instale `nginx-http-bootstrap.conf` como o site `sysjb`, sem ativar simultaneamente o site padrão.
   Crie `/var/www/letsencrypt/.well-known/acme-challenge`; valide `nginx -t` antes de recarregar.
   Emita um certificado com ambos os nomes e lineage `milhardasorte.online` usando certbot/webroot.
6. Instale `sysjb-cloudflare-realip.conf` e `sysjb-proxy.conf` em `/etc/nginx/snippets/` e o updater em `/usr/local/sbin/` (`0750`).
   Execute o updater para confiar somente nos CIDRs oficiais. Não use `set_real_ip_from 0.0.0.0/0`.
   Troque o site pelo `nginx-sysjb.conf` somente depois de existir o certificado; valide e recarregue.
7. Configure Cloudflare com registros A apontando para `152.67.52.26`, proxy habilitado e SSL **Full (strict)**.
   O firewall deve permitir HTTPS somente dos CIDRs Cloudflare, preservando as regras internas da Oracle e SSH.
   HTTP deve continuar disponível para renovação ACME pelo Cloudflare. Não habilite UFW indiscriminadamente.
8. Provisione cada operador pelo comando `pnpm operator:mfa --email ...` em terminal confiável.
   O segredo TOTP só é persistido depois de confirmar um código do autenticador. Sem MFA não há login do painel.
9. Instale `backup-sysjb.sh` em `/usr/local/sbin/` com modo `0700`, os units de backup e habilite o timer.
   O backup inclui banco e `.env`, portanto fica somente root. Configure um remote rclone criptografado em
   `/etc/sysjb/backup.env` (`0600`) como `SYSJB_BACKUP_REMOTE=sysjb-crypt:daily` antes de considerar cópia externa pronta.
   O script não apaga backups. Defina retenção e teste restauração em outro banco antes de liberar movimentação real.

Integrações financeiras permanecem desligadas até credenciais, IPs e webhooks serem validados. DNS/TLS e acesso externo
devem ser testados separadamente; estes arquivos não modificam firewall nem Cloudflare automaticamente.
