# DevSecOps Pipeline Patterns

Integrating security into every stage of the CI/CD pipeline, shifting detection left and enforcing automated gates.

## Shift-Left Security Principles

- Find vulnerabilities as early as possible: in the IDE, at commit time, and during CI — not after deployment.
- Make security checks fast and non-blocking in early stages (warnings), then enforcing (gates) in later stages.
- Treat security findings like bugs: track, prioritize, and fix them within normal sprint cycles.
- Security is a shared responsibility, not a gatekeeping function. Enable developers with tooling and education.

## SAST — Static Application Security Testing

**Purpose**: Analyse source code for vulnerabilities without executing it.

**Tools**:
- **CodeQL**: Semantic code analysis, built into GitHub code scanning. Supports most common languages.
- **SonarQube / SonarCloud**: Multi-language static analysis. Covers security, reliability, maintainability.
- **Semgrep**: Lightweight, pattern-based scanning. Fast, supports custom rules, good for enforcing team standards.
- **Bandit** (Python), **ESLint security plugins** (JavaScript/TypeScript).

**Pipeline Integration**:
- Run SAST on every pull request. Report findings as PR comments or annotations.
- Define severity thresholds: block merges on Critical/High findings; warn on Medium.
- Maintain a suppression file for accepted risks (with justification and expiry date).

## DAST — Dynamic Application Security Testing

**Purpose**: Test the running application by sending crafted requests to find runtime vulnerabilities.

- Run against staging or ephemeral environments, not production.
- Tools: OWASP ZAP (open source), Burp Suite (commercial), Web Security Scanner in Security Command Center for public App Engine, GKE, and Compute Engine applications. For Cloud Run, use ZAP against the test service; its documentation does not list Cloud Run as a supported Web Security Scanner target.
- Integrate into the CD pipeline after deployment to a test environment.
- DAST complements SAST; each catches different vulnerability classes.

## Dependency Vulnerability Scanning

**Purpose**: Detect known CVEs in third-party libraries and transitive dependencies.

**Tools**:
- **Artifact Analysis**: Scans container images in Artifact Registry, including operating system packages and common language packages inside them.
- **Vulnerability Assessment for Google Cloud** (Security Command Center): Finds software vulnerabilities on Compute Engine VMs and in GKE nodes and containers without an agent. Cloud Run coverage was in Preview when this guide was written.
- **Snyk**: Developer-focused, supports npm, pip, Maven, Go modules. Provides fix PRs.
- **Dependabot** (GitHub native): Automated dependency update PRs with vulnerability alerts.
- **npm audit / pip-audit / cargo audit**: Built-in language-level tools for quick local checks.

**Pipeline Integration**:
- Scan on every build. Fail the build on Critical/High severity CVEs with known exploits.
- Generate an SBOM (Software Bill of Materials) using Syft or Trivy for supply chain transparency.
- Review and update dependencies at least monthly; automate with Dependabot or Renovate.

## IaC Security Scanning

**Purpose**: Detect misconfigurations in infrastructure-as-code before deployment.

**Tools**:
- **TFLint** with the Google ruleset: Terraform linter. Catches invalid values and deprecated syntax.
- **Trivy** (`trivy config`): Finds misconfigurations such as public buckets and open firewall rules. It replaces tfsec.
- **Checkov**: Multi-framework scanner (Terraform, Kubernetes, Dockerfile). Policy-as-code with custom rules.
- **Security Command Center IaC validation**: Compares a Terraform plan with the security posture deployed to your organization. Needs the Premium tier at organization level. Command: `gcloud scc iac-validation-reports create`.
- **Organization Policy**: Not a scanner, but the backstop. It rejects a non-compliant resource at creation, whoever creates it and with whatever tool.

**Pipeline Integration**:
- Run the scanners before `terraform apply`. Fail the pipeline on High findings.
- Scan the plan as well as the source: `terraform plan -out=tfplan`, then `terraform show -json tfplan > tfplan.json`. The plan shows the real values after variables and modules are resolved. It can contain secrets, so do not publish it as a public build artifact.
- Maintain exception rules in code (not out-of-band) with mandatory justification comments.

## Secret Detection

**Purpose**: Prevent credentials, API keys, and tokens from being committed to source control.

**Tools**:
- **truffleHog**: Scans git history for high-entropy strings and known secret patterns.
- **Gitleaks**: Fast, configurable, supports CI and pre-commit. Good default ruleset.
- **GitHub secret scanning**: Built-in for GitHub repos; alerts on committed secrets from known providers.

**Best Practices**:
- Install pre-commit hooks for secret detection on every developer machine.
- Run secret scanning in CI as a backup for missed pre-commit hooks.
- If a secret is committed: revoke immediately, rotate, then clean git history.
- Store secrets in Secret Manager, never in code or environment files.
- Avoid the most common Google Cloud leak, the service account key file: do not create one. Use Workload Identity Federation for CI, and block key creation with an organization policy (`iam.managed.disableServiceAccountKeyCreation`).

## Container Image Scanning

**Purpose**: Detect OS-level and application-level vulnerabilities in container images.

- **Artifact Analysis**: With automatic scanning on, it scans each image pushed to Artifact Registry and keeps checking it against new CVEs. It stops updating results for images not pulled in the last 30 days.
- **Trivy**: Comprehensive open-source scanner. Covers OS packages, language libraries, and IaC files.
- Scan during the build as well, before the push: `gcloud artifacts docker images scan`, then `gcloud artifacts docker images list-vulnerabilities`. Fail the build if the list contains a Critical finding.
- Artifact Analysis reports; it does not block. To stop unapproved images, use Binary Authorization on Cloud Run and GKE: the pipeline signs an attestation after the scan passes, and the platform refuses images without it.
- Use minimal base images (distroless, Alpine) to reduce attack surface.
- Rebuild and rescan images weekly to pick up newly disclosed CVEs.

## Security Gates in CI/CD

Define clear pass/fail criteria at each pipeline stage:

| Stage | Gate | Action on Failure |
|-------|------|-------------------|
| Commit | Secret detection | Block commit (pre-commit hook) |
| PR | SAST scan | Block merge on Critical/High |
| Build | Dependency scan | Fail build on Critical with exploit |
| Build | IaC scan | Fail build on High |
| Deploy to staging | DAST scan | Block promotion to production |
| Deploy to prod | Image scan and Binary Authorization attestation | Block deployment on Critical or missing attestation |
| Post-deploy | Artifact Analysis and Security Command Center findings | Alert and create ticket |

Automate exceptions with time-boxed waivers that require security team approval and auto-expire.
