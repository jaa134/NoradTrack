#!/usr/bin/env bash
# One-time interactive setup on macOS or Linux. Only the public key goes into hPanel.
set -euo pipefail
umask 077
repo=jaa134/NoradTrack
env_api="repos/$repo/environments/production"
gh=${GH_CLI:-gh}
command -v "$gh" >/dev/null || { echo "Install GitHub CLI first."; exit 1; }
tmp=$(mktemp -d)
cleanup() { rm -rf -- "$tmp"; }
trap cleanup EXIT

echo "This connects $repo to noradtrack.jacob-alspaw.com and enables releases from main."
source hosting/site.sh
echo "The site directory is ~/$root."
preflight=$(site_check_command)
echo "In hPanel, open SSH Access for the site and enable SSH."
read -rp "SSH IP address or hostname: " host
read -rp "SSH port [65002]: " port
port=${port:-65002}
read -rp "SSH username: " user
if ! [[ $host =~ ^[A-Za-z0-9][A-Za-z0-9.-]*$ && $port =~ ^[0-9]{1,5}$ && $user =~ ^[A-Za-z0-9_][A-Za-z0-9_-]*$ ]]; then
  echo "Use the three fields from SSH Access. No SSH command or password is needed."
  exit 1
fi

"$gh" auth status --hostname github.com >/dev/null 2>&1 || "$gh" auth login --hostname github.com --git-protocol ssh --skip-ssh-key --web
[[ $("$gh" api user --jq .login) == jaa134 ]] || { echo "Sign in as jaa134 to continue."; exit 1; }
if [[ $("$gh" api "repos/$repo/environments" --jq '.environments[] | select(.name=="production") | .name') != production ]]; then
  "$gh" api -X PUT "$env_api" --silent --input - <<'JSON'
{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}
JSON
fi
if [[ $("$gh" api "$env_api" --jq '.deployment_branch_policy.custom_branch_policies') != true ]]; then
  echo "In GitHub, restrict the production environment to the main branch and rerun setup."
  exit 1
fi
policies=$("$gh" api "$env_api/deployment-branch-policies" --paginate --jq '.branch_policies[] | [.type,.name] | join(":")')
if [[ -z $policies ]]; then
  "$gh" api -X POST "$env_api/deployment-branch-policies" -f name=main -f type=branch --silent
elif [[ $policies != branch:main ]]; then
  echo "The existing production branch rules differ. Review them in GitHub before proceeding."
  exit 1
fi

ssh-keygen -q -t ed25519 -N '' -C "noradtrack-actions-$(date +%Y%m%d-%H%M)" -f "$tmp/deploy"
echo
echo "Under SSH Access, add a public key named NoradTrack GitHub Actions."
cat "$tmp/deploy.pub"
if command -v pbcopy >/dev/null && pbcopy < "$tmp/deploy.pub"; then echo "Public key copied to the clipboard."; fi
echo "Check the server fingerprint against the matching one shown in hPanel before accepting."
while true; do
  read -rp "After saving the public key, press Return to test SSH (q to stop). " reply
  [[ $reply != q ]] || exit 1
  if ssh -F /dev/null -p "$port" -i "$tmp/deploy" -o IdentitiesOnly=yes -o PreferredAuthentications=publickey \
    -o ConnectTimeout=15 -o StrictHostKeyChecking=ask -o UserKnownHostsFile="$tmp/known_hosts" \
    -o GlobalKnownHostsFile=/dev/null -o UpdateHostKeys=no "$user@$host" \
    "$preflight"; then
    break
  fi
  echo "SSH or the site directory check failed. Check hPanel and allow a minute for the saved key."
done

set_secret() { "$gh" secret set "$1" --repo "$repo" --env production; }
set_secret HOSTINGER_KNOWN_HOSTS < "$tmp/known_hosts"
printf '%s' "$host" | set_secret HOSTINGER_HOST
printf '%s' "$port" | set_secret HOSTINGER_PORT
printf '%s' "$user" | set_secret HOSTINGER_USER
set_secret HOSTINGER_KEY < "$tmp/deploy"
"$gh" variable set HOSTINGER_AUTO_DEPLOY --repo "$repo" --body true
echo "Automatic deployments enabled. Checking the workflow on main."
if "$gh" api "repos/$repo/contents/.github/workflows/ci.yml?ref=main" -H 'Accept: application/vnd.github.raw+json' | grep 'HOSTINGER_AUTO_DEPLOY' >/dev/null; then
  "$gh" workflow run ci.yml --repo "$repo" --ref main -f hostinger=publish
  echo "Release requested. Follow its progress at https://github.com/$repo/actions"
else
  echo "The first push containing the Hostinger workflow will start the release."
fi
