#!/usr/bin/env bash
set -euo pipefail
project=dualidad-1cd03
account=duality-deployer@$project.iam.gserviceaccount.com
pool=duality-github
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
[[ "$number" =~ ^[0-9]+$ ]]
gcloud iam service-accounts describe "$account" --project="$project" >/dev/null
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --project="$project"
flags=(--project="$project" --location=global)
if ! gcloud iam workload-identity-pools describe "$pool" "${flags[@]}" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$pool" "${flags[@]}"
fi
provider=(github "${flags[@]}" --workload-identity-pool="$pool")
condition="assertion.repository_id == '1503347976' && assertion.workflow_ref == '9marioandres6/duality/.github/workflows/hosting.yml@refs/heads/main' && assertion.event_name == 'workflow_dispatch'"
if ! gcloud iam workload-identity-pools providers describe "${provider[@]}" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers create-oidc "${provider[@]}" \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
    --attribute-condition="$condition"
fi
gcloud iam service-accounts add-iam-policy-binding "$account" --project="$project" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/attribute.repository_id/1503347976" >/dev/null
echo "GitHub setup complete. Project number: $number"
