#!/usr/bin/env bash
# Before a deploy: remove secrets a rolled-back attempt of this stack left behind, so CloudFormation can create them again.
# Usage: scripts/clear-leftover-secrets.sh <StackName> <env>   (deploy.yml runs it; region and credentials come from the job)
#
# A secret is deleted only if ALL hold:
#   1. CloudFormation tagged it as created by this stack (aws:cloudformation:stack-name = <StackName>);
#   2. the stack no longer manages it (a rollback kept it under RemovalPolicy.RETAIN);
#   3. it has a single version, the one CloudFormation wrote: nobody ever stored a value in it.
# Values are never read. Anything else is listed and kept.
set -euo pipefail
STACK=${1:?stack name}; ENV_NAME=${2:?environment}
STATUS=$(aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[0].StackStatus' --output text 2>/dev/null || echo NONE)
case "$STATUS" in
  NONE) echo "No stack $STACK yet: nothing to clear."; exit 0 ;;
  *_IN_PROGRESS) echo "Stack $STACK is $STATUS: not clearing anything."; exit 0 ;;
esac
MANAGED=$(aws cloudformation list-stack-resources --stack-name "$STACK" \
  --query "StackResourceSummaries[?ResourceType=='AWS::SecretsManager::Secret'].PhysicalResourceId" --output text | tr '\t' '\n')
CANDIDATES=$(aws secretsmanager list-secrets --filters Key=name,Values="pactlab/${ENV_NAME}/" Key=tag-key,Values=aws:cloudformation:stack-name Key=tag-value,Values="$STACK" \
  --query 'SecretList[].ARN' --output text | tr '\t' '\n' | sed '/^$/d')
cleared=0
for arn in $CANDIDATES; do
  grep -qxF "$arn" <<<"$MANAGED" && continue
  name=$(aws secretsmanager describe-secret --secret-id "$arn" --query Name --output text)
  versions=$(aws secretsmanager list-secret-version-ids --secret-id "$arn" --include-deprecated --query 'length(Versions)' --output text)
  if [ "$versions" = 1 ]; then
    aws secretsmanager delete-secret --secret-id "$arn" --force-delete-without-recovery >/dev/null
    echo "Cleared $name: left by a rolled-back deploy and never given a value."
    cleared=$((cleared + 1))
  else
    echo "::warning::Kept $name: left by a rolled-back deploy but it has $versions versions (a value was stored). The deploy will fail on it; ask for it to be checked."
  fi
done
echo "Leftover secrets cleared: $cleared"
