#!/usr/bin/env bash
# Runs the pipeline of docs/recipes/gitlab-ci.md in a real GitLab, on a runner with the setting that
# page shows (.github/workflows/gitlab.yml), and looks for the three PDFs in its artifacts. It needs
# Docker, jq, unzip, 6 GB of memory and about ten minutes. From the repository root:
#
#   test/recipes/gitlab/check.sh <image>
set -euo pipefail
image=${1:?the image to check}
root=$PWD
work=$(mktemp -d)
cd "$work"
address=http://127.0.0.1:8929
GITLAB_TOKEN=glpat-$(openssl rand -hex 16)
export GITLAB_TOKEN RUNNER_CONFIG=$work/runner
echo "::add-mask::$GITLAB_TOKEN"
compose() { docker compose --file "$root/test/recipes/gitlab/compose.yaml" "$@"; }
fail() {
  echo "::error::$1"
  exit 1
}
api() { curl --fail-with-body --silent --show-error --header "PRIVATE-TOKEN: $GITLAB_TOKEN" "$@"; }

mkdir runner project
trap 'compose down --volumes > /dev/null 2>&1 || true' EXIT
# the image's own check can pass before the database is set up, so the sign-in page has to answer
compose up --detach gitlab
# by the clock, so that the logs print before the job's own limit ends it
deadline=$((SECONDS + 900))
until curl --fail --silent --max-time 10 --output /dev/null "$address/users/sign_in"; do
  [ "$SECONDS" -lt "$deadline" ] || {
    compose logs --tail 100 gitlab
    fail "GitLab did not start"
  }
  sleep 5
done
compose exec -T gitlab gitlab-rails runner '
  token = User.find_by_username("root").personal_access_tokens.create!(
    name: "check", scopes: ["api", "write_repository"], expires_at: 1.day.from_now)
  token.set_token(ENV.fetch("GITLAB_TOKEN")); token.save!'

# public, so that the job `data` can read the sample from the project as if from a monitoring
project=$(api --data "name=reports&visibility=public" "$address/api/v4/projects" | jq --exit-status .id)
api --request PUT --data "ci_pipeline_variables_minimum_override_role=maintainer" \
  --output /dev/null "$address/api/v4/projects/$project"
runner=$(api --data "runner_type=project_type&project_id=$project&run_untagged=true" \
  "$address/api/v4/user/runners" | jq --exit-status --raw-output .token)
echo "::add-mask::$runner"

# the runner as the page sets it up: its command, with the folder this runner has as its
# /etc/gitlab-runner and the file of this checkout, and its setting beside what every runner has
command=$(sed -n 's/^ *sudo \(curl .*seccomp\.json\)$/\1/p' "$root/docs/recipes/gitlab-ci.md")
[ -n "$command" ] || fail "the page shows no command for the settings file"
sed -e "s#/etc/gitlab-runner/#runner/#" \
  -e "s#https://raw\.githubusercontent\.com/eizedev/pagestone/v[0-9.]*/#file://$root/#" \
  <<< "$command" > settings.bash
bash -euo pipefail settings.bash
[ -s runner/seccomp.json ] || fail "the page's command put no settings file beside the configuration"
setting=$(grep -m 1 '^ *security_opt = ' "$root/docs/recipes/gitlab-ci.md") || fail "the page shows no setting"
cat > runner/config.toml << EOF
concurrent = 1
check_interval = 3
[[runners]]
  name = "check"
  url = "http://gitlab:8929"
  token = "$runner"
  executor = "docker"
  [runners.docker]
    image = "alpine:3"
    network_mode = "pagestone-gitlab"
    # the image of this checkout is in no registry
    pull_policy = "if-not-present"
$setting
EOF
compose up --detach runner

cd project
mkdir reports
cp "$root"/recipes/service-reports/{customers.csv,availability.csv,service-reports.mts} .
cp "$root/recipes/service-reports/reports/service-report.json" reports/
sed "s#ghcr\.io/eizedev/pagestone:[0-9.]*#$image#" "$root/recipes/service-reports/gitlab-ci.yml" > .gitlab-ci.yml
git init --quiet --initial-branch main
git add .
git -c user.name=check -c user.email=check@example.com commit --quiet --message "Monthly reports"
git push --quiet "http://root:$GITLAB_TOKEN@127.0.0.1:8929/root/reports.git" main
cd ..

pipeline=$(api --json '{"ref": "main", "variables": [
  {"key": "MONTH", "value": "2026-11"},
  {"key": "AVAILABILITY_URL", "value": "http://gitlab:8929/root/reports/-/raw/main/availability.csv"}]}' \
  "$address/api/v4/projects/$project/pipeline" | jq --exit-status .id)
status=none
for _ in $(seq 120); do
  status=$(api "$address/api/v4/projects/$project/pipelines/$pipeline" | jq --raw-output .status)
  case $status in success | failed | canceled | skipped) break ;; esac
  sleep 5
done
for job in $(api "$address/api/v4/projects/$project/jobs" | jq '.[].id'); do
  echo "== The log of job $job"
  api "$address/api/v4/projects/$project/jobs/$job/trace"
done
[ "$status" = success ] || {
  compose logs --tail 50 runner
  fail "the pipeline ended as $status"
}

api --location --output artifacts.zip \
  "$address/api/v4/projects/$project/jobs/artifacts/main/download?job=reports"
unzip -q artifacts.zip
for customer in northwind harbour lakeside; do
  head -c 5 "pdfs/2026-11/$customer.pdf" | grep -q '%PDF-' || fail "$customer has no PDF"
done
echo "The pipeline printed the three reports."
