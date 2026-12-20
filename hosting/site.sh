#!/usr/bin/env bash
# Both the setup helper and the runner must use the subdomain's document root.
root=domains/jacob-alspaw.com/public_html/noradtrack

# Resolve both directories on the server to reject links into another site.
site_check_command() {
  cat <<EOF_REMOTE
set -e
command -v rsync >/dev/null
test -w .
test ! -L .noradtrack-backups
test "\$(cd '$root' && pwd -P)" = "\$(pwd -P)/$root"
cd '$root'
test -w .
for item in .htaccess data data/active.csv index.html _nuxt textures; do
  test ! -L "\$item"
done
EOF_REMOTE
}
