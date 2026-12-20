#!/usr/bin/env bash
# Runs on the GitHub-hosted Linux runner. Never mirror or delete the hosting account.
set -Eeuo pipefail
mode=${1:-check-connection}
[[ $mode == publish || $mode == check-connection ]] || exit 2
if ! [[ ${HOSTINGER_HOST:-} =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ &&
        ${HOSTINGER_USER:-} =~ ^[a-zA-Z0-9_][a-zA-Z0-9_-]*$ &&
        ${HOSTINGER_PORT:-} =~ ^[0-9]{1,5}$ &&
        -n ${HOSTINGER_KEY:-} && -n ${HOSTINGER_KNOWN_HOSTS:-} ]]; then
  echo "::error::Check the five Hostinger secrets in the production environment." >&2
  exit 1
fi

source hosting/site.sh
preflight=$(site_check_command)
work=$(mktemp -d)
cleanup() {
  if [[ -S "$work/session" ]]; then
    ssh -F "$work/config" -O exit noradtrack >/dev/null 2>&1 || true
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
printf '%s\n' "$HOSTINGER_KEY" > "$work/key"
chmod 600 "$work/key"
printf '%s\n' "$HOSTINGER_KNOWN_HOSTS" > "$work/known_hosts"
unset HOSTINGER_KEY HOSTINGER_KNOWN_HOSTS
cat > "$work/config" <<EOF
Host noradtrack
  HostName $HOSTINGER_HOST
  Port $HOSTINGER_PORT
  User $HOSTINGER_USER
  IdentityFile $work/key
  IdentitiesOnly yes
  BatchMode yes
  ConnectTimeout 45
  ControlPath $work/session
  ControlPersist 60
  ServerAliveInterval 15
  StrictHostKeyChecking yes
  UserKnownHostsFile $work/known_hosts
  GlobalKnownHostsFile /dev/null
EOF
export RSYNC_RSH="ssh -F $work/config"
remote() { ssh -F "$work/config" noradtrack "$@"; }

# Open one authenticated connection for all SSH and rsync operations. Only this
# step can retry. Keep raw SSH errors private because they can contain account details.
connect() {
  local attempt status reason delay
  for attempt in 1 2 3; do
    echo "Connecting to Hostinger over SSH (attempt $attempt/3, 45s timeout)"
    if LC_ALL=C ssh -F "$work/config" -MNf noradtrack 2>"$work/connection.log"; then
      echo "Hostinger SSH authentication succeeded."
      return 0
    else
      status=$?
    fi

    case "$(cat "$work/connection.log")" in
      *"Host key verification failed"*|*"REMOTE HOST IDENTIFICATION HAS CHANGED"*)
        echo "::error::SSH host key verification failed. Verify the server fingerprint in hPanel before updating known hosts." >&2
        exit "$status" ;;
      *"Permission denied"*|*"Load key"*|*"Too many authentication failures"*|*"no such identity"*)
        echo "::error::SSH authentication failed. Check the deployment user and key in the production environment." >&2
        exit "$status" ;;
      *"timed out"*|*"Operation timeout"*) reason="SSH connection timed out" ;;
      *"Connection refused"*) reason="SSH connection refused" ;;
      *"Connection reset"*|*"Connection closed"*|*"closed by remote host"*) reason="SSH connection interrupted" ;;
      *"Network is unreachable"*|*"No route to host"*) reason="SSH server unreachable" ;;
      *"Temporary failure in name resolution"*) reason="Temporary SSH hostname lookup failure" ;;
      *"Could not resolve hostname"*)
        echo "::error::SSH hostname lookup failed. Check the host against hPanel." >&2
        exit "$status" ;;
      *)
        echo "::error::SSH setup failed (exit $status). Check the SSH configuration and the server details in hPanel." >&2
        exit "$status" ;;
    esac

    if (( attempt == 3 )); then
      echo "::error::$reason after 3 attempts. Check SSH access, the host, port and network restrictions. No upload started." >&2
      exit "$status"
    fi
    delay=$((attempt * 10))
    echo "::warning::$reason on attempt $attempt/3. Retrying in ${delay}s." >&2
    sleep "$delay"
  done
}
connect

# Once a write is possible, restore overwritten files on failure instead of
# repeating the upload. Never delete a subdomain or unrelated file.
restore=false
failed() {
  local status=$?
  trap - ERR
  echo "::error::Hostinger failed during $stage (exit $status)." >&2
  if [[ $restore == true ]]; then
    echo "Restoring the previous files from $backup."
    remote "rsync -rc $backup/ $root/" || echo "::error::Restore failed. Use the backup shown above."
  fi
  exit "$status"
}
stage="remote directory and rsync checks"
trap failed ERR

dest=noradtrack:$root/
release=.output/public
remote "$preflight"
stage="download of the existing .htaccess"
mkdir "$work/remote"
rsync -r --include='/.htaccess' --exclude='*' "$dest" "$work/remote/"
stage="validation of .htaccess"
node hosting/merge-config.mjs "$work/remote/.htaccess" "$work/.htaccess"

stage="upload preview"
sync=(rsync -rc --chmod="Du=rwx,Dgo=rx,Fu=rw,Fgo=r" --delay-updates)
# Always exclude the server-managed catalog. A first release can seed it once.
assets=(--exclude=/index.html --exclude=/.htaccess --exclude=/data/active.csv)
"${sync[@]}" --dry-run --stats "${assets[@]}" "$release/" "$dest"
"${sync[@]}" --dry-run --stats "$work/.htaccess" "$release/index.html" "$dest"
if [[ $mode == check-connection ]]; then
  echo "Hostinger connection verified. No public files changed."
  exit 0
fi

stage="backup creation"
id=${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}
[[ $id =~ ^[0-9]+-[0-9]+$ ]] || exit 2
backup=.noradtrack-backups/$id
remote "umask 077; mkdir -p .noradtrack-backups && mkdir $backup"
echo "Backup of replaced files under ~/$backup"
# rsync resolves relative backup paths from the destination. Climb back to
# the account home so the parent portfolio can never serve a backup.
relative=$backup
IFS=/ read -ra parts <<< "$root"
for _ in "${parts[@]}"; do relative=../$relative; done
sync+=(--backup --backup-dir="$relative")

restore=true
stage="asset upload"
"${sync[@]}" "${assets[@]}" "$release/" "$dest"
stage="initial catalog upload"
rsync -c --ignore-existing --chmod=u=rw,go=r "$release/data/active.csv" "${dest}data/"
stage="server configuration and homepage upload"
"${sync[@]}" "$work/.htaccess" "$release/index.html" "$dest"
stage="live site verification"
node hosting/verify-release.mjs --live
trap - ERR
