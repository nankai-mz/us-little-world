#!/bin/bash
# Feed a single public key and the reviewed receiver source via the installer.
set -euo pipefail
umask 077
[[ $EUID == 0 ]]
[[ $(systemctl show -p WorkingDirectory --value us-web.service) == /opt/us-web/current ]]
[[ $(systemctl show -p User --value us-web.service) == us-web ]]
[[ -L /opt/us-web/current && -f /opt/us-web/current/manifest.json ]]
[[ -f /opt/us-web/current/scripts/check-web-origin.mjs ]]
[[ $(stat -c %U /opt/us-web/releases) == root ]]
[[ $public_key =~ ^ssh-ed25519\ [A-Za-z0-9+/]{68}$ ]]
program=/usr/local/sbin/us-web-front
keys=/root/.ssh/authorized_keys
[[ ! -e $program && ! -L $program && ! -L $keys ]]
if [[ -e $keys ]]; then
    ! grep -Fq "$public_key" "$keys" || exit 1
fi
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
write_receiver > "$tmp"
echo "$receiver_hash  $tmp" | sha256sum -c -
/usr/bin/python3 -I -c 'import ast,sys; ast.parse(open(sys.argv[1]).read())' "$tmp"
SSH_ORIGINAL_COMMAND=status /usr/bin/python3 -I "$tmp"
install -m 0700 "$tmp" "$program"
mkdir -p /root/.ssh
printf '\nrestrict,command="/usr/bin/python3 -I %s" %s us-web-front\n' "$program" "$public_key" >> "$keys"
echo "us-web-front installed"
