# Terraform Best Practices for Google Cloud

## Purpose
Guidelines for building maintainable, secure, and testable Google Cloud infrastructure with Terraform. These practices apply to Terraform 1.17 and the `hashicorp/google` provider 8.x. Terraform is the only infrastructure-as-code tool.

## Module Layout

Two kinds of module do different jobs:
- **Root module**: a directory where you run `terraform plan` and `apply`. It has a backend, a provider, and real values.
- **Reusable module**: a building block that a root module calls. It has no backend and no `provider` block.

### Recommended Structure
```
/infrastructure
  /modules
    /service              # Cloud Run service, its service account, its IAM
      main.tf  variables.tf  outputs.tf  versions.tf
      /tests
        service.tftest.hcl
    /database             # Cloud SQL instance, backups, users
    /network              # VPC, subnets, Cloud NAT, firewall policy
  /environments
    /dev                  # one root module per environment
      backend.tf  main.tf  providers.tf  versions.tf  terraform.tfvars
    /staging
    /prod
```

### Rules
- One root module, one state, and one Google Cloud project per environment. Do not use Terraform workspaces to separate environments: they share one backend and its access.
- All environments call the same modules. Differences are input values (size, instance counts), never different resources.
- Each module builds one logical unit. Pass in what it depends on, such as a network ID; do not create shared resources inside it.
- Give every variable a type and a description, and add `validation` where a wrong value is costly. Output only what callers need.
- Never hardcode project IDs or regions in a module.
- Start with one root module per environment. Split it by lifecycle (network, data, compute) when plans become slow or different teams own the parts. Databases change rarely; services change daily.
- To share values between root modules, prefer an input variable or a data source. `terraform_remote_state` needs read access to the entire other state, secrets included.

## State

Keep state in a Cloud Storage bucket. The `gcs` backend locks the state during a run.

```hcl
# environments/prod/backend.tf
terraform {
  backend "gcs" {
    bucket = "example-prod-tfstate"
    prefix = "platform"
  }
}
```

- The bucket must exist before `terraform init`. Create it once, with object versioning, uniform bucket-level access, and public access prevention on.
- Use a separate bucket per environment, so that dev credentials cannot read production state.
- Only the CI service accounts and a few administrators get access. State can contain sensitive values in plain text.
- Never edit state by hand. Use `moved`, `import`, and `removed` blocks, which reviewers can see in a pull request.

## Versions and Provider

```hcl
# environments/prod/versions.tf
terraform {
  required_version = "~> 1.17.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
  }
}

# environments/prod/providers.tf
provider "google" {
  project = var.project_id
  region  = var.region
  default_labels = {
    environment = "prod"
    team        = "example-team"
  }
}
```

- Pin with `~>` in root modules. In reusable modules, set only a minimum version.
- Commit `.terraform.lock.hcl`. Upgrade providers in a separate pull request, and read the upgrade guide for each major version.
- `default_labels` reaches every resource with a `labels` field, which makes cost reports work. It does not reach Cloud SQL: set `settings.user_labels` on the instance. Labels are for reporting. Tags are a different feature, used in IAM and organization policy conditions.
- Enable APIs with `google_project_service`. Leave `disable_on_destroy` unset, or removing one resource can switch off an API for the whole project.

## Lifecycle and Deletion Protection

Many resources refuse deletion by default. Some of that protection exists only inside Terraform, so the console and `gcloud` can still delete the resource.

| Resource | Setting | What It Does |
|----------|---------|--------------|
| `google_sql_database_instance` | `deletion_protection` | On by default. Terraform only |
| `google_sql_database_instance` | `settings.deletion_protection_enabled` | Off by default. Blocks deletion from everywhere; turn it on in production |
| `google_container_cluster`, `google_cloud_run_v2_service`, `google_bigquery_table` | `deletion_protection` | On by default. Terraform only |
| `google_firestore_database` | `delete_protection_state` | Off by default. Set `DELETE_PROTECTION_ENABLED` in production. Separately, `deletion_policy` is `ABANDON` by default: destroying the resource only removes it from state, and the database keeps running and costing money |
| `google_project` | `deletion_policy` | `PREVENT` by default. Terraform only |
| `google_storage_bucket` | `force_destroy` | Leave `false`, so a bucket that holds objects cannot be destroyed |

- To delete a protected resource, turn the protection off, apply, then destroy. Do this in a reviewed change.
- Add `lifecycle { prevent_destroy = true }` to irreplaceable resources. It fails the plan, but it does not help if someone deletes the whole `resource` block.
- In any plan, stop at `must be replaced` on a database, bucket, or cluster. Replacement deletes the original.
- If the delivery pipeline deploys new Cloud Run images, ignore that field, or the next `apply` puts the old image back. `gcloud run deploy` also sets the two client fields, which would show as drift:

```hcl
lifecycle {
  ignore_changes = [template[0].containers[0].image, client, client_version]
}
```

## IAM

Most resources have three IAM resource types. "Authoritative" means that Terraform removes anything it did not define. Choosing the wrong one can lock people out.

| Type | Effect | Use |
|------|--------|-----|
| `google_*_iam_member` | Adds one member to one role; leaves the rest alone | Default choice |
| `google_*_iam_binding` | Owns the full member list of one role; removes other members | When Terraform must control everyone who holds a role on one resource |
| `google_*_iam_policy` | Owns the entire policy; removes every other role and member | Avoid. Never use `google_project_iam_policy`: it can remove your own access and that of Google-managed service agents |

- Do not combine `_policy` with the other two on one resource, or `_binding` with `_member` for the same role. They undo each other on every apply.
- `_member` does not report grants added outside Terraform. Look for those with Cloud Asset Inventory.
- Grant on the smallest resource that works: one bucket, one secret, one topic.

```hcl
resource "google_service_account" "orders" {
  account_id   = "orders-api"
  display_name = "Orders API"
}

# Good: one role on one bucket
resource "google_storage_bucket_iam_member" "orders_read" {
  bucket = google_storage_bucket.orders.name
  role   = "roles/storage.objectViewer"
  member = google_service_account.orders.member
}

# Bad: write access to almost everything in the project
resource "google_project_iam_member" "orders" {
  project = var.project_id
  role    = "roles/editor"
  member  = google_service_account.orders.member
}
```

## Secrets

`sensitive = true` hides a value in the output. It does not keep the value out of state. A data source that reads a secret also stores it in state.

- Best: no secret at all. Use the workload's service account, and IAM database authentication for Cloud SQL.
- Next: Terraform creates the empty `google_secret_manager_secret` and its IAM. A person or a rotation job adds the value outside Terraform.
- If Terraform must handle the value, use an ephemeral resource with a write-only argument (a name that ends in `_wo`). Neither is saved in the plan or state. Raise the version to rotate it:

```hcl
# random_password comes from the hashicorp/random provider
ephemeral "random_password" "db" {
  length = 32
}

resource "google_secret_manager_secret_version" "db" {
  secret                 = google_secret_manager_secret.db.id
  secret_data_wo         = ephemeral.random_password.db.result
  secret_data_wo_version = "1"
}
```

- Never create `google_service_account_key`. The private key goes into state.

## Secure Defaults

- **Cloud Storage**: `public_access_prevention = "enforced"` and `uniform_bucket_level_access = true`
- **Cloud SQL**: `ipv4_enabled = false` with a private network, `ssl_mode = "ENCRYPTED_ONLY"`, backups and point-in-time recovery on
- **Cloud Run**: set `service_account`, and set `ingress` to internal or load balancer traffic unless the default URL must be public. Grant `roles/run.invoker` to named callers; `allUsers` makes the service public
- **Firewall**: target service accounts or secure tags; no 0.0.0.0/0 for SSH, RDP, or databases
- **Encryption**: data at rest is always encrypted. Add a Cloud KMS key only when you must control the key
- **Logging**: turn on Data Access audit logs for sensitive data (`google_project_iam_audit_config`), and set log retention (`google_logging_project_bucket_config`)

Back these up with organization policies. A module default protects people who use the module; an organization policy protects the whole organization.

## Testing

| Check | Command | Catches |
|-------|---------|---------|
| Format and syntax | `terraform fmt -check -recursive`, `terraform validate` | Typos, wrong types |
| Lint | `tflint` with the `tflint-ruleset-google` plugin | Invalid values such as a wrong machine type |
| Module behavior | `terraform test` | Broken logic, lost security settings |
| Security scan | `checkov -d .`, or `checkov -f` on a JSON plan | Public buckets, missing backups |
| Your own rules | Conftest (Open Policy Agent) on a JSON plan, or Terraform Policy (`terraform plan -policies=DIR`; needs HashiCorp's separate `tfpolicy-plugin` program) | Missing labels, regions that are not allowed |

Mock the provider for fast tests that need no project or credentials:

```hcl
# modules/database/tests/database.tftest.hcl
mock_provider "google" {}

run "production_is_highly_available" {
  command = plan

  variables {
    environment = "prod"
  }

  assert {
    condition     = google_sql_database_instance.main.settings[0].availability_type == "REGIONAL"
    error_message = "Production databases must run in two zones."
  }
}
```

- A mock does not check that Google Cloud accepts the configuration. For critical modules, also apply them in a test project, with deletion protection off so that the test can clean up.
- Test security settings, backups, and scaling limits. Do not test that Terraform itself works.
- With Security Command Center Premium at organization level, `gcloud scc iac-validation-reports create` checks a JSON plan against your organization policies.

## Running Terraform in CI

People do not run `apply` from a laptop. The pipeline does:

1. **Pull request**: run the checks above, then `terraform plan -lock=false` for each environment. A reviewer reads the plan.
2. **Merge**: run `terraform plan -out=tfplan`, get approval for production, then run `terraform apply tfplan`. Applying the saved plan means that what was approved is what runs.
3. **Every day**: run `terraform plan -detailed-exitcode`. Exit code 0 means no changes, 1 means an error, and 2 means drift or an unapplied change.

A saved plan can contain sensitive values. Restrict who can download it and delete it soon after.

### Keyless Authentication
- **Cloud Build** runs as a service account that you choose. No key is needed.
- **GitHub Actions** uses Workload Identity Federation: Google Cloud trusts the token GitHub gives the job and returns short-lived credentials. Use the `google-github-actions/auth` action, and give the job the `id-token: write` permission.
- Always limit the provider with an `attribute_condition`. Without one, a token from any repository on GitHub is accepted by the provider:

```hcl
resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.ci.workload_identity_pool_id
  workload_identity_pool_provider_id = "github"
  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.repository" = "assertion.repository"
    "attribute.ref"        = "assertion.ref"
  }
  attribute_condition = "assertion.repository_owner_id == \"123456789\" && assertion.repository == \"example-org/example-repo\""
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}
```

- Use two service accounts per environment. The plan account can only read resources and state. Locking writes a file to the state bucket, so give this account no write access and plan with `-lock=false`; an account that can write state can corrupt the next production apply. The apply account can make changes; grant `roles/iam.workloadIdentityUser` on it only to the identities whose mapped `ref` is the main branch.
- Pull request code is not yet reviewed, and `terraform plan` can run code from it. Never give it the apply account, and do not run plans for pull requests from forks. Do not use the `pull_request_target` trigger: its `ref` is the default branch, so it passes the check above.
