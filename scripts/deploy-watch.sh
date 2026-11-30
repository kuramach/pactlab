#!/usr/bin/env bash
# Hot deploys (T-205): the deploy and rollback workflows wait through the bake, and say plainly when ECS rolled
# a release back and which deployment alarm did it.
#
#   scripts/deploy-watch.sh wait <env> <stack>      until web and api finish rolling out (exit 1 if rolled back)
#   scripts/deploy-watch.sh explain <env> <stack>   after a failed deploy: what ECS did, and which alarm fired
set -euo pipefail
MODE=${1:?wait|explain}; ENV_NAME=${2:?env}; STACK=${3:?stack}
CLUSTER="pactlab-$ENV_NAME"
OUTPUTS=$(aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs" --output json 2>/dev/null || echo '[]')
out() { node -e 'const o = (JSON.parse(process.argv[1]) || []).find((x) => x.OutputKey === process.argv[2]); console.log(o ? o.OutputValue : "")' "$OUTPUTS" "$1"; }
SERVICES=$(printf '%s %s' "$(out WebServiceName)" "$(out ApiServiceName)" | xargs)
ALARMS=$(out DeploymentAlarms | tr ',' ' ')
[ -n "$ALARMS" ] || ALARMS="pactlab-$ENV_NAME-web-5xx-rate pactlab-$ENV_NAME-web-p95-latency pactlab-$ENV_NAME-api-5xx-rate pactlab-$ENV_NAME-api-p95-latency"
summary() { echo "$1"; [ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "$1" >> "$GITHUB_STEP_SUMMARY"; }

explain() {
  local said=false
  for SERVICE in $SERVICES; do
    REASON=$(aws ecs describe-services --cluster "$CLUSTER" --services "$SERVICE" \
      --query "services[0].deployments[?rolloutState=='FAILED'] | [0].rolloutStateReason" --output text 2>/dev/null || true)
    if [ -n "$REASON" ] && [ "$REASON" != None ]; then summary "**${SERVICE##*-App}**: $REASON"; said=true; fi
  done
  FIRING=$(aws cloudwatch describe-alarms --alarm-names $ALARMS --state-value ALARM --query 'MetricAlarms[].AlarmName' --output text 2>/dev/null || true)
  if [ -n "$FIRING" ] && [ "$FIRING" != None ]; then
    for A in $FIRING; do summary "**Rolled back: alarm $A** (the release went back to the one before; see docs/runbooks/rollback.md)."; done
  elif [ "$said" = false ]; then
    summary "The deploy failed before ECS rolled anything out, or rolled back on a failed health check (the circuit breaker). See the step above."
  fi
}

case "$MODE" in
  explain) explain ;;
  wait)
    [ -n "$SERVICES" ] || { echo "No services to watch (first deploy?)"; exit 0; }
    DEADLINE=$(( $(date +%s) + 25 * 60 ))
    while :; do
      STATES=""
      for SERVICE in $SERVICES; do
        STATES="$STATES $(aws ecs describe-services --cluster "$CLUSTER" --services "$SERVICE" --query "services[0].deployments[?status=='PRIMARY'] | [0].rolloutState" --output text)"
      done
      echo "rollout:$STATES"
      case "$STATES" in *FAILED*) summary "A deployment alarm or health check rolled this release back."; explain; exit 1 ;; esac
      if ! tr ' ' '\n' <<<"$STATES" | sed '/^$/d' | grep -qv '^COMPLETED$'; then summary "Bake passed: web and api stayed healthy, no deployment alarm fired."; exit 0; fi
      [ "$(date +%s)" -lt "$DEADLINE" ] || { summary "Still rolling out after 25 minutes; check the ECS console."; exit 1; }
      sleep 15
    done ;;
  *) echo "usage: deploy-watch.sh wait|explain <env> <stack>" >&2; exit 2 ;;
esac
