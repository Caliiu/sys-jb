#!/bin/sh
# POSIX shell; Ubuntu 22.04; update the nginx include from official Cloudflare IP lists.
set -eu
[ "$(id -u)" -eq 0 ] || { echo 'Execute como root.' >&2; exit 1; }
DEST=/etc/nginx/snippets/sysjb-cloudflare-realip.conf
WORK=$(mktemp -d /run/sysjb-cloudflare.XXXXXX)
curl -fsS --max-time 30 https://www.cloudflare.com/ips-v4 -o "$WORK/v4"
curl -fsS --max-time 30 https://www.cloudflare.com/ips-v6 -o "$WORK/v6"
python3 - "$WORK/v4" "$WORK/v6" "$WORK/validated.conf" <<'PY'
import ipaddress
import pathlib
import sys

lines = ['# Generated from https://www.cloudflare.com/ips-v4 and /ips-v6.']
for filename, version in zip(sys.argv[1:3], (4, 6)):
    raw = pathlib.Path(filename).read_text().splitlines()
    if not raw or len(raw) > 100:
        raise SystemExit('Cloudflare returned an empty or oversized list')
    for value in raw:
        network = ipaddress.ip_network(value.strip(), strict=True)
        if network.version != version or network.prefixlen == 0 or not network.is_global:
            raise SystemExit('Invalid Cloudflare CIDR')
        lines.append(f'set_real_ip_from {network};')
lines.extend(['real_ip_header CF-Connecting-IP;', 'real_ip_recursive off;'])
pathlib.Path(sys.argv[3]).write_text('\n'.join(lines) + '\n')
PY
if [ -f "$DEST" ]; then cp -p "$DEST" "$WORK/previous.conf"; fi
install -m 0644 "$WORK/validated.conf" "$DEST"
if ! nginx -t; then
    if [ -f "$WORK/previous.conf" ]; then install -m 0644 "$WORK/previous.conf" "$DEST"; fi
    echo "Configuração recusada; diagnóstico em $WORK" >&2
    exit 1
fi
systemctl reload nginx
echo "Faixas Cloudflare atualizadas. Arquivos de diagnóstico: $WORK"
