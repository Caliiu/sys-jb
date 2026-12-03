#!/bin/sh
# POSIX shell; Ubuntu 22.04; root-only DB/config backup. Does not remove previous backups.
set -eu
umask 077
[ "$(id -u)" -eq 0 ] || { echo 'Execute como root.' >&2; exit 1; }
ROOT=/srv/sysjb/current
DEST=/var/backups/sysjb
STAMP=$(date -u +%Y-%m-%dT%H%M%SZ)
install -d -m 0700 "$DEST"
WORK=$(mktemp -d "$DEST/$STAMP.XXXXXX")
docker compose --project-name sysjb --project-directory "$ROOT" exec -T postgres \
    pg_dump -U postgres -d sysjb -Fc > "$WORK/database.dump"
test -s "$WORK/database.dump"
docker compose --project-name sysjb --project-directory "$ROOT" exec -T postgres \
    pg_restore --list < "$WORK/database.dump" > "$WORK/archive-list.txt"
install -m 0600 "$ROOT/.env" "$WORK/production.env"
if [ -f "$ROOT/REVISION" ]; then install -m 0600 "$ROOT/REVISION" "$WORK/REVISION"; fi
(
    cd "$WORK"
    sha256sum database.dump production.env > SHA256SUMS
)
# Optional destination must be a preconfigured encrypted rclone remote (for example sysjb-crypt:daily).
if [ -n "${SYSJB_BACKUP_REMOTE:-}" ]; then
    rclone copy "$WORK" "$SYSJB_BACKUP_REMOTE/$(basename "$WORK")"
fi
echo "Backup verificado: $WORK"
