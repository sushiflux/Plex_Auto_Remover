#!/bin/sh
set -eu

PUID="${PUID:-99}"
PGID="${PGID:-100}"

# Only plain decimal ids are accepted: setpriv and chown would also take a name ("root") or a padded zero ("00"),
# which turns into uid/gid 0 and slips past a plain text comparison with "0".
for pair in "PUID=$PUID" "PGID=$PGID"; do
  name="${pair%%=*}"
  value="${pair#*=}"
  case "$value" in
    ''|*[!0-9]*|???????????*)
      echo "$name must be a numeric id (digits only, at most 10), got '$value'. Example: PUID=99 PGID=100." >&2
      exit 1
      ;;
  esac
  # Arithmetic comparison, so 0, 00 and 0000 are all recognised as root.
  if [ "$value" -eq 0 ]; then
    echo "Refusing to run as root ($name=$value). Set $name to the id of an unprivileged user, e.g. PUID=99 PGID=100." >&2
    exit 1
  fi
done

mkdir -p /config
chown -R "$PUID:$PGID" /config
chmod 700 /config
# Tighten existing data once: folders 700, files 600
find /config -type d -exec chmod 700 {} +
find /config -type f -exec chmod 600 {} +
umask 077

exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups --no-new-privs \
  dotnet /app/PlexAutoRemover.dll
