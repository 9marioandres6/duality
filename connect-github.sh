#!/usr/bin/env bash
# Run once as a project administrator. GitHub receives short-lived credentials.
set -euo pipefail
project=dualidad-1cd03
number=168382719681
account="duality-deployer@$project.iam.gserviceaccount.com"
pool=duality-releases
role=dualityReleaseRules
repo=1503347976
workflow=9marioandres6/duality/.github/workflows/hosting.yml@refs/heads/duality-release

if [[ $(gcloud projects describe "$project" --format='value(projectNumber)') != "$number" ]]; then
  echo "Unexpected Google project number. Stopping." >&2
  exit 1
fi
gcloud iam service-accounts describe "$account" --project="$project" >/dev/null
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  --project="$project"

# Dedicated pool. Never trust another repository, branch, pull request or workflow.
flags=(--project="$project" --location=global)
if ! gcloud iam workload-identity-pools describe "$pool" "${flags[@]}" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$pool" "${flags[@]}"
fi
provider=(github "${flags[@]}" --workload-identity-pool="$pool")
condition="assertion.repository_id == '$repo' && assertion.repository_owner_id == '14045999' && assertion.workflow_ref == '$workflow' && assertion.event_name == 'push' && assertion.ref == 'refs/heads/duality-release'"
mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id'
if ! gcloud iam workload-identity-pools providers describe "${provider[@]}" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers create-oidc "${provider[@]}" \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping="$mapping" --attribute-condition="$condition"
else
  gcloud iam workload-identity-pools providers describe "${provider[@]}" --format=json |
    python3 -c 'import json,sys
p=json.load(sys.stdin)
if (p.get("attributeCondition") != sys.argv[1] or
    p.get("oidc",{}).get("issuerUri") != "https://token.actions.githubusercontent.com" or
    p.get("attributeMapping",{}).get("attribute.repository_id") != "assertion.repository_id"):
    sys.exit("Unexpected provider configuration. Stopping.")' "$condition"
fi

# Read database metadata and publish Firebase rules. No document or index writes.
permissions=(
  datastore.databases.getMetadata firebase.projects.get resourcemanager.projects.get
  serviceusage.services.get serviceusage.services.use
  firebaserules.releases.create firebaserules.releases.get firebaserules.releases.list
  firebaserules.releases.update firebaserules.rulesets.create firebaserules.rulesets.get
  firebaserules.rulesets.list firebaserules.rulesets.test
)
if gcloud iam roles describe "$role" --project="$project" >/dev/null 2>&1; then
  gcloud iam roles describe "$role" --project="$project" --format=json |
    python3 -c 'import json,sys
if set(json.load(sys.stdin)["includedPermissions"]) != set(sys.argv[1:]):
    sys.exit("Existing custom role has different permissions. Stopping.")' "${permissions[@]}"
else
  gcloud iam roles create "$role" --project="$project" --title="Duality rules publisher" \
    --permissions="$(IFS=,; echo "${permissions[*]}")" --stage=GA
fi
for binding in roles/firebasehosting.admin "projects/$project/roles/$role"; do
  gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:$account" \
    --role="$binding" --condition=None --quiet >/dev/null
done

gcloud iam service-accounts add-iam-policy-binding "$account" --project="$project" \
  --role=roles/iam.workloadIdentityUser --condition=None \
  --member="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/attribute.repository_id/$repo" >/dev/null

echo "Duality release access configured. Allow several minutes for Google to apply it."
