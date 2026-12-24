# Infrastructure Guide

## Infrastructure as Code

Terraform defines all Google Cloud infrastructure. See `terraform-best-practices.md` for how to structure, test, and run it.

| Tool | Use It For | Considerations |
|------|----------|---------------|
| Terraform, `hashicorp/google` provider | Every resource in every environment | State needs its own protected Cloud Storage bucket |
| Terraform, `hashicorp/google-beta` provider | A resource or field that is only in beta | Limit it to the resources that need it; beta features can change |
| Infrastructure Manager | Teams that want Google Cloud to run Terraform and hold the state | Supports a fixed set of Terraform versions, which lags behind new releases, and uses an old one unless you name a version. Run `gcloud infra-manager terraform-versions list --location=REGION` first, and check the price of newer versions |
| `gcloud` | Looking things up, and one-off setup such as the state bucket | A resource changed with `gcloud` is drift |
| Docker Compose | Local development, simple multi-container apps | Not for production orchestration |

## CI/CD Pipeline Design

### Standard Pipeline Stages
```
[Source] -> [Lint] -> [Build] -> [Unit Test] -> [SAST] -> [Package] ->
[Integration Test] -> [Deploy Staging] -> [E2E Test] -> [Security Scan] ->
[Approval Gate] -> [Deploy Production] -> [Smoke Test] -> [Monitor]
```

### Stage Requirements
- **Lint**: Fail fast on formatting and static analysis violations. Under 30 seconds.
- **Build**: Compile/transpile, resolve dependencies. Cache aggressively. Under 2 minutes.
- **Unit Test**: Full suite. Fail the pipeline on any failure. Under 3 minutes.
- **SAST**: Static security scan. Block on high/critical findings. Under 5 minutes.
- **Package**: Build container image or deployment artifact. Tag with commit SHA, push to Artifact Registry, and deploy by digest.
- **Integration Test**: Run against test database and mock external services. Under 10 minutes.
- **Deploy Staging**: Automated. Mirror production topology at reduced scale.
- **E2E Test**: Critical paths only. Under 15 minutes. Flaky tests quarantined, not skipped.
- **Security Scan**: DAST against staging. Dependency vulnerability check.
- **Approval Gate**: Manual approval for production (optional, based on risk appetite).
- **Deploy Production**: Automated with selected deployment strategy. Promote the same image that passed staging; do not rebuild it.
- **Smoke Test**: Verify core endpoints respond correctly post-deploy. Under 2 minutes.

## Deployment Strategies

### Blue-Green
- Two identical environments; traffic switches atomically
- **On Google Cloud**: On Cloud Run, deploy a revision with no traffic, test it at its tagged URL, then move all traffic to it
- **Pro**: Instant rollback, zero downtime
- **Con**: Double infrastructure cost on VMs and GKE (little on Cloud Run, where a revision with no traffic scales to zero unless it has a tag and its own minimum instances), database schema sync complexity
- **Use when**: Zero-downtime required, database changes are backward-compatible

### Canary
- Route small percentage of traffic (1-5%) to new version, gradually increase
- **On Google Cloud**: Cloud Run splits traffic between revisions; Cloud Deploy automates canary steps for Cloud Run and GKE
- **Pro**: Limited blast radius, real-user validation
- **Con**: Requires traffic splitting, metric comparison automation
- **Use when**: High-traffic systems, need to validate under real load

### Rolling
- Replace instances incrementally (1 at a time or N at a time)
- **On Google Cloud**: The default for GKE Deployments; managed instance groups do it with their update policy
- **Pro**: Little extra infrastructure, gradual rollout
- **Con**: Mixed versions running simultaneously, slower rollback
- **Use when**: Stateless services, backward-compatible changes

### Recreate
- Stop all old instances, start all new instances
- **Pro**: Simple, no version mixing
- **Con**: Downtime during transition
- **Use when**: Acceptable maintenance window, breaking changes

## Monitoring & Observability Stack

### The Four Pillars
1. **Metrics**: Numeric measurements over time (CPU, latency, error count)
   - Tool examples: Cloud Monitoring, Managed Service for Prometheus, Grafana, Datadog
   - Key metrics: RED (Rate, Errors, Duration) for services; USE (Utilization, Saturation, Errors) for resources

2. **Logs**: Structured event records from application and infrastructure
   - Format: JSON on stdout with `severity`, `message`, service, trace, context. Cloud Logging reads `severity` and `logging.googleapis.com/trace`, so use those names
   - Tool examples: Cloud Logging, ELK stack, Loki
   - Retention: Set it on the log bucket to match your requirements; the `_Default` bucket keeps logs for 30 days unless you change it. Route logs you must keep for longer to Cloud Storage or BigQuery with a sink

3. **Traces**: Request flow across services
   - Tool examples: Cloud Trace, Jaeger, Zipkin. Instrument with OpenTelemetry
   - Instrument: HTTP handlers, database calls, external API calls, queue operations

4. **Alerts**: Automated notifications for anomalies
   - Alert on symptoms (error rate > 1%), not causes (CPU > 80%)
   - Severity levels: P1 (page), P2 (ticket), P3 (dashboard)
   - Include runbook link in every alert (the documentation field of a Cloud Monitoring alerting policy)
   - Send alerts through a notification channel to your on-call tool, such as PagerDuty; Google Cloud does not provide on-call rotas

## Container Orchestration Checklist

For containerized deployments, define:
- [ ] Base image selection (minimal, security-patched, pinned version)
- [ ] Multi-stage build for smaller production images
- [ ] Health check endpoint (`/health` or `/ready`; Cloud Run reserves some paths that end in `z`, so avoid `/healthz`)
- [ ] Graceful shutdown handling (SIGTERM, drain connections; Cloud Run allows 10 seconds before it kills the container)
- [ ] Resource limits (CPU, memory) to prevent noisy-neighbor issues
- [ ] Secrets management (not in image, not in plain env vars -- use Secret Manager, mounted as a volume on Cloud Run)
- [ ] Dedicated service account with only the roles this workload needs (not the default Compute Engine service account)
- [ ] Log output to stdout/stderr (not file-based)
- [ ] Non-root user in container
- [ ] Read-only filesystem where possible (on Cloud Run, files written to the container filesystem use its memory)

## Environment Strategy

Each persistent environment is its own Google Cloud project, grouped under folders. The project keeps billing, quota, IAM, and deletion separate, so a mistake in dev cannot reach production.

```
Local Dev    -> Developer laptop, docker-compose, hot reload
CI           -> Ephemeral, created per pipeline run, destroyed after
Staging      -> Persistent, mirrors production topology, reduced scale
Production   -> Full scale, multi-zone, monitoring and alerting active
```

Parity rules:
- Staging MUST use the same Terraform modules as production (parameterized for scale)
- Staging MUST use the same database engine and version as production
- Staging SHOULD have representative (anonymized) data volume
