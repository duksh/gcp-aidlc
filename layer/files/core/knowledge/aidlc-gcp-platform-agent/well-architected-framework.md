# Google Cloud Well-Architected Framework

## Purpose
A structured approach for evaluating architectures against Google Cloud recommendations across six pillars. Use this framework during architecture reviews, before production launches, and periodically for existing workloads. The source is https://docs.cloud.google.com/architecture/framework. It also has perspectives for specific areas, such as AI and ML or financial services; read the one that matches your workload.

## Six Pillars Overview

| Pillar | Focus | Key Metric |
|--------|-------|------------|
| Operational excellence | Deploy, operate, monitor, and manage workloads efficiently | Mean time to recovery (MTTR) |
| Security, privacy, and compliance | Protect data and workloads, meet regulations | Number of open security findings |
| Reliability | Recover from failures, meet demand | SLO attainment (e.g., 99.9% of requests succeed) |
| Cost optimization | Get business value from spending | Cost per transaction/user |
| Performance optimization | Design and tune resources for performance | Latency percentiles (p50, p95, p99) |
| Sustainability | Minimize environmental impact | Resources and carbon per unit of work |

## Pillar 1: Operational Excellence

### Key Questions
- Which SLOs show that the workload is ready and performing?
- How do you detect, respond to, and learn from incidents?
- How do you automate and control change?
- How do you keep resources managed and improve operations over time?

### Best Practices
- **Infrastructure as code**: All resources defined in Terraform, version controlled
- **Observability**: Structured logs (Cloud Logging), traces (Cloud Trace), custom metrics (Cloud Monitoring), instrumented with OpenTelemetry
- **Runbooks and playbooks**: Documented procedures for common operational tasks and incident response, linked from each alert. Google Cloud does not manage on-call rotas, so connect alerts to a tool that does
- **Deployment automation**: CI/CD pipelines with automated testing, canary rollouts by Cloud Run traffic splitting or Cloud Deploy, automatic rollback
- **Game days**: Regularly simulate failures to validate operational readiness

### Common Anti-Patterns
- Manual infrastructure changes via the console
- Logging only errors (missing context for debugging)
- No runbooks for common failure modes
- Deploying on Friday afternoons without monitoring

## Pillar 2: Security, Privacy, and Compliance

### Key Questions
- How do you verify every access request, instead of trusting the network it came from (zero trust)?
- How early in development do security checks run?
- How do you detect and investigate security events?
- Which regulations apply, and what evidence do you keep?

### Best Practices
- **Identity**: One service account per workload, no downloaded keys, Workload Identity Federation for CI, enforced 2-step verification for people, narrow predefined roles
- **Guardrails**: Organization policies that block risky settings everywhere, such as service account key creation, public buckets, and public IP addresses on Cloud SQL
- **Detection**: Security Command Center for findings and Cloud Audit Logs for who did what. Admin Activity logs are always on. Data Access logs are off for most services, so turn them on for sensitive data
- **Data protection**: Google Cloud encrypts data at rest by default. Use Cloud KMS keys when you must control or revoke the key. Require TLS 1.2+ in transit. Classify data with Sensitive Data Protection
- **Network**: Give VMs and databases no external IP address, send outbound traffic through Cloud NAT, and allow traffic with firewall policies that target service accounts or secure tags. A subnet is not "public" or "private"; the external IP address and the firewall rules decide exposure
- **Data exfiltration**: Put sensitive projects inside a VPC Service Controls perimeter
- **Incident response**: Forensic access prepared in advance, automated containment playbooks

### Common Anti-Patterns
- Basic roles (Owner, Editor) for workloads, or roles granted on a whole project when one bucket is enough
- Running on the default Compute Engine service account
- Secrets in code or plain environment variables (use Secret Manager)
- Buckets shared with `allUsers`, or SSH open to 0.0.0.0/0 (use Identity-Aware Proxy to reach VMs)
- Databases that accept unencrypted connections

## Pillar 3: Reliability

### Key Questions
- Which user experience does each SLO protect, and is the target realistic?
- Where are the single points of failure: a VM, a zone, or a region?
- How does your workload adapt to demand, and what quotas will it reach?
- How does it degrade when a dependency fails?
- How do you test recovery from failures and from data loss?

### Best Practices
- **Multiple zones**: Run critical components in at least 2 zones. Cloud Run does this for you. Compute Engine needs a regional managed instance group. Cloud SQL needs `availability_type = "REGIONAL"`
- **Multiple regions**: Only when an SLO or recovery target requires it. Cloud Run does not move traffic to another region by itself; deploy to each region behind a global load balancer, and set a readiness probe and at least one minimum instance per region so that traffic leaves an unhealthy region (Cloud Run service health)
- **Autoscaling**: Configure both scale-out and scale-in. Set a maximum that your database connections can support
- **Fault isolation**: Use bulkheads, circuit breakers, and timeouts for all remote calls
- **Backup and recovery**: Automated backups with tested restore procedures, define RPO/RTO. High availability is not a backup: a deleted row is deleted on the standby too
- **Failure testing**: Stop instances, trigger a database failover (`gcloud sql instances failover`), and add latency to verify resilience

### Common Anti-Patterns
- A single-zone database or VM in production
- No health checks on load balancer backends
- Untested backup restores (backups exist but recovery has never been validated)
- Hard dependencies on services without fallback behavior
- Finding a project quota during a traffic peak (check quotas and request increases before launch)

## Pillar 4: Cost Optimization

### Key Questions
- How does spending connect to business value?
- Who sees and owns the cost of each workload?
- Do you provision only what you need?
- How do you review and act on savings?

### Best Practices
- **Visibility**: Export Cloud Billing data to BigQuery from day one, set budgets, and label resources. A budget sends alerts; it does not stop spending
- **Right-sizing**: Review Recommender and FinOps hub suggestions monthly
- **Pricing models**: Committed use discounts for steady-state use, Spot VMs for fault-tolerant workloads, on-demand for variable/unpredictable
- **Storage lifecycle**: Lifecycle rules that move objects to Nearline, Coldline, or Archive storage, or Autoclass when access patterns are unknown. Check minimum storage durations and retrieval fees first
- **Eliminate waste**: Stop unused VMs, delete unattached persistent disks, release unused static external IP addresses

### Common Anti-Patterns
- No labels (cannot attribute costs to teams or products)
- Running development VMs and databases 24/7 (schedule stop outside business hours)
- Minimum instances set on Cloud Run services in development (let them scale to zero)
- Paying on-demand prices for predictable workloads (use committed use discounts)

## Pillar 5: Performance Optimization

### Key Questions
- What are the performance requirements of each layer?
- How do you use elasticity to match demand?
- Can you scale and tune each component separately?
- How do you monitor and improve performance?

### Best Practices
- **Right-size resources**: Start small, measure, and adjust — do not guess capacity
- **Caching**: Cloud CDN for static content, Memorystore for application data
- **Database selection**: Match engine to access pattern (Cloud SQL for joins, Firestore for documents, Bigtable for very high throughput by key, BigQuery for analytics)
- **Async processing**: Offload long-running tasks to Pub/Sub or Cloud Tasks, keep API response times fast
- **Location**: Keep services and their database in the same region
- **Load testing**: Establish baseline performance and test at 2-3x expected peak load

### Common Anti-Patterns
- Running application queries on BigQuery (it is built for analytics, not single-row lookups)
- Choosing Bigtable for a small dataset (you pay for nodes even when idle; Firestore usually fits better)
- Over-provisioned instances running at 5% utilization
- Synchronous processing of tasks that users do not need to wait for
- No performance baseline — cannot detect degradation without a reference point

## Pillar 6: Sustainability

### Key Questions
- How do you select regions to minimize carbon impact?
- How do you minimize resources required for your workload?
- How do you measure progress?

### Best Practices
- **Region choice**: Prefer regions marked Low CO2 when latency, cost, and data residency rules allow
- **Efficient resources**: Consider Arm-based Axion machine types (such as C4A) after testing that your software runs on Arm
- **Scale to demand**: Scale down during low traffic, schedule non-production shutdowns
- **Managed services**: Serverless and managed services optimize resource utilization across customers
- **Data management**: Delete unnecessary data, use appropriate storage classes, compress data
- **Measurement**: Track emissions by project with the Carbon Footprint report

## Well-Architected Review Process

### When to Conduct
- Before production launch (mandatory)
- Quarterly for critical workloads
- After significant architectural changes
- When performance or cost issues arise

### Steps
1. Select the workload scope (one application or service, and its projects)
2. Collect evidence: Security Command Center findings, Recommender suggestions, SLO reports, and the billing export
3. Walk through each pillar's questions with the team
4. Identify high-risk issues and improvement opportunities
5. Prioritize remediation by risk and effort
6. Create action items with owners and deadlines
7. Re-review after remediation to verify closure
