# Google Cloud Cost Optimization Patterns (FinOps)

## Purpose
Practical strategies for reducing Google Cloud costs without sacrificing reliability or performance. Cost optimization is an ongoing discipline, not a one-time exercise. Prices, discounts and limits change: look them up on the product's pricing page or in the pricing calculator, and never quote them from memory.

## The Loop: Inform, Optimize, Operate

| Phase | Question | Google Cloud tools |
|-------|----------|--------------------|
| Inform | Who spends what, and on which service? | Projects, labels, Billing reports, Billing export to BigQuery |
| Optimize | What is wasted, and what is the cheapest way to run the rest? | Recommender, FinOps hub, commitments, Spot VMs, storage lifecycle |
| Operate | How do we keep it that way? | Budgets, anomaly alerts, quotas, monthly review with named owners |

Work in this order. Remove waste, then rightsize, then buy commitments. A commitment bought first locks in the waste.

## Inform: Cost Allocation

### Projects First, Then Labels
- Use one project per application and environment (for example `example-shop-prod`), grouped under folders. The project is the cleanest cost boundary. A few costs, such as support, sit on the billing account instead.
- Use labels to split cost inside a project. Labels are for reporting. Resource Manager tags are a different feature, mainly for policy conditions.
- Some costs carry no resource label. Put the same labels on the project so queries can fall back to them.

### Required Labels
Label keys and values are lowercase. Define and enforce a minimum set:
```
project-name: example-shop
environment:  dev | staging | prod
team:         team-name
cost-center:  cost-center-code
service:      service-name
```

### Enforcement
- Set `default_labels` on the Terraform `google` provider so every resource that supports labels gets them.
- Fail the pipeline when a Terraform plan contains a resource without the required labels.
- For services that support it, add a custom organization policy constraint that checks `resource.labels`. Test it in dry-run mode first. It does not change existing resources.
- Label from day one. A new label does not rewrite costs already exported.

### Billing Export to BigQuery
- Turn on the export when the billing account is created, into a dataset in the `US` or `EU` multi-region. That fills in history from the start of the previous month, on first setup only. Other locations get no history.
- Enable the **standard** export (cost by service, SKU, project, label) and the **detailed** export (adds resource-level cost, and is required for GKE cost allocation).
- Keep the dataset in a dedicated project with restricted access. Data arrives with a delay, and the current month is not final.

Cost by service and team, net of credits (standard export):
```sql
SELECT
  service.description AS service_name,
  COALESCE(
    (SELECT l.value FROM UNNEST(labels) AS l WHERE l.key = 'team'),
    (SELECT l.value FROM UNNEST(project.labels) AS l WHERE l.key = 'team'),
    'unlabelled') AS team,
  ROUND(
    SUM(CAST(cost AS NUMERIC))
    + SUM(IFNULL((SELECT SUM(CAST(c.amount AS NUMERIC)) FROM UNNEST(credits) AS c), 0)),
    2) AS net_cost
FROM `example-billing.billing_export.gcp_billing_export_v1_XXXXXX_XXXXXX_XXXXXX`
WHERE invoice.month = '202601'
  AND _PARTITIONTIME >= TIMESTAMP('2026-01-01')  -- scan fewer partitions
GROUP BY service_name, team
ORDER BY net_cost DESC;
```
- Credits are negative amounts, so add them. Sum them in a subquery as above: joining to `UNNEST(credits)` repeats a row once per credit and counts its cost more than once.
- Newer spend-based commitments show up as a lower `cost`, not as a credit on the usage row. Reports that calculate savings must handle both forms.
- Watch the `unlabelled` share. If it grows, fix labelling before discussing team budgets.

### Cost by Owner for FOCUS Tools
FOCUS is an open format for cloud bills, so one tool can read bills from any provider. Google Cloud has a separate FOCUS export, in preview in late 2026. Check its current status and columns before building on it.

FOCUS tools expect a `Tags` column with JSON such as `{"team":"checkout"}`. Google's export has no `Tags` column. It lists labels in `x_Labels` and `x_ProjectLabels` instead. This query translates them for one finished month:
```sql
WITH bill AS (
  SELECT
    BillingPeriodStart, BillingCurrency, BilledCost,
    COALESCE(
      (SELECT l.value FROM UNNEST(x_Labels) AS l WHERE l.key = 'team'),
      (SELECT l.value FROM UNNEST(x_ProjectLabels) AS l WHERE l.key = 'team')) AS team,
    COALESCE(
      (SELECT l.value FROM UNNEST(x_Labels) AS l WHERE l.key = 'service'),
      (SELECT l.value FROM UNNEST(x_ProjectLabels) AS l WHERE l.key = 'service')) AS service
  FROM `example-billing.gcp_billing_immutable_XXXXXX_XXXXXX_XXXXXX_US.gcp_billing_export_focus_XXXXXX_XXXXXX_XXXXXX`
  WHERE BillingPeriodStart >= TIMESTAMP('2026-01-01')
    AND BillingPeriodStart < TIMESTAMP('2026-02-01')
)
SELECT
  BillingPeriodStart, BillingCurrency,
  SUM(BilledCost) AS BilledCost,
  TO_JSON_STRING(STRUCT(team, service)) AS Tags
FROM bill
GROUP BY BillingPeriodStart, BillingCurrency, Tags;
```
- Save the result as CSV. [FiceCal](https://duksh.github.io/ficecal/#/start), a free calculator from the maker of this edition, reads it: choose "Check my business", then load the file in the card "Cloud cost per customer, by team or product". The file stays in the browser.
- `BilledCost` already includes credits. Do not add `x_Credits` as well, unlike in the standard export above.
- `"team":null` means nobody owns that cost. Tax and support can land there too.
- Compare the total with the invoice the first time.
- The result has only the columns needed to split cost. It is not a complete FOCUS file, so a FOCUS validator will reject it.

## Operate: Budgets, Alerts and Caps

- **A budget sends alerts. It does not stop spending.** Usage continues past 100%.
- Alert at 50%, 80% and 100% of actual spend, plus 100% of forecasted spend to get an earlier warning.
- Create a budget per environment and per large project, and alert the owning team. Review the Anomalies page in Cloud Billing for spikes a monthly budget would hide.
- To limit exposure, use controls that act before the bill: Cloud Run maximum instances, autoscaler maximums, API quotas, BigQuery custom quotas.
- Cloud Billing also has spend cap budgets that pause new usage of one eligible service in one project. Only some services qualify, and existing resources such as storage keep costing money. Check the current list before relying on it.
- Detaching billing from a project through a budget's Pub/Sub notification stops all its services and can lose data. Use it only for sandboxes. Notifications lag usage, so some overspend is still possible.

## Compute: Rightsizing and Waste

### Process
1. Open the FinOps hub in Cloud Billing for the ranked savings list. Its data comes from Recommender.
2. Check each recommendation covers a normal period, including month-end or seasonal peaks.
3. Resize in non-production first, then production in a maintenance window. Changing a VM's machine type needs a stop and start.
4. Record the owner and the expected saving. Confirm the saving in the billing export the next month.

List recommendations from the command line:
```
gcloud recommender recommendations list --project=example-shop-prod \
  --location=us-central1-a \
  --recommender=google.compute.instance.MachineTypeRecommender
```

### Common Findings
- VMs sized by guess at launch and never revisited
- Idle VMs, unattached disks, unused static external IP addresses, forgotten Cloud SQL instances
- Whole projects that nobody uses (the unattended project recommender finds them)
- x86 machine types where the software also runs on Arm. Compare price-performance with your own load test.

### Action Items
- Schedule non-production VMs to stop outside working hours with Compute Engine instance schedules
- Stop non-production Cloud SQL instances when idle (`gcloud sql instances patch INSTANCE --activation-policy=never`). Storage and IP addresses are still charged.

## Pricing Models

### On-Demand
- No commitment, highest unit price
- Use for: new applications, short-term spikes, and anything without a stable usage pattern
- Some Compute Engine machine series earn sustained use discounts automatically

### Committed Use Discounts (CUDs)
- 1-year or 3-year commitments. **They cannot be cancelled or reduced**, and you pay even if you use less.
- **Resource-based**: vCPU and memory of a machine series in a region. Suits very steady Compute Engine or GKE Standard nodes.
- **Compute flexible (spend-based)**: an hourly spend across eligible Compute Engine, GKE and Cloud Run usage. Suits workloads that may change machine family, region or platform.
- Other services, such as Cloud SQL and Firestore, have their own commitments.
- Start with the steady baseline, not the average, and leave peaks on-demand. Several small commitments bought over time are safer than one large one.
- Review utilization (are we using what we bought?) and coverage (how much steady use is still on-demand?) monthly.

### Spot VMs
- Large discount, but Google can take the VM back at any time with very short notice, and capacity is not guaranteed
- Use for: batch processing, CI/CD workers, data processing, fault-tolerant workers in a managed instance group or GKE
- Best practice: save progress to Cloud Storage, handle the shutdown signal, spread across zones and machine types, and keep some on-demand capacity
- Never use for: databases, single-instance workloads, or anything that cannot tolerate interruption

## Cloud Run

- With minimum instances at 0, a service scales to zero and idle time costs nothing under request-based billing. This is the best default for dev, staging and low-traffic services.
- Minimum instances reduce cold starts but are billed while idle. Set them only on user-facing production services with a measured latency need.
- **Request-based billing** charges CPU while handling requests, starting and shutting down. **Instance-based billing** charges for the instance's whole life at a lower unit rate. Consider it for steady traffic or background work. Recommender suggests the switch when it would be cheaper.
- Set CPU and memory from a load test, not a guess. Too little can make requests slower and cost more.
- Raise concurrency when the application can handle it: more requests per instance means fewer instances. Load test, and check database connection counts.
- Always set maximum instances. It limits both cost and the load on the database.
- Filter events in the Eventarc trigger or Pub/Sub subscription so the service runs only for relevant ones.

## GKE

- **Autopilot** bills general-purpose workloads for the CPU, memory and storage that Pods **request**, not what they use. Oversized requests are the waste. Pods that select specific hardware are billed for the whole node plus a premium.
- **Standard** bills for nodes, full or empty. Pod density and node autoscaling are what matter.
- Turn on GKE cost allocation (`cost_management_config` in Terraform). The detailed export then carries `goog-k8s-cluster-name` and `k8s-namespace` labels, so cost can be split by namespace.
- Use Vertical Pod Autoscaler in recommendation mode to correct requests.
- Each cluster has a management fee. Prefer namespaces in a few clusters to one cluster per small application.

See `gke-patterns.md` for scaling and namespace design.

## Storage: Cloud Storage Classes and Lifecycle

| Class | Access pattern | Watch for |
|-------|----------------|-----------|
| Standard | Frequent | Highest storage price, no retrieval fee |
| Nearline | About monthly | Retrieval fee, 30-day minimum storage |
| Coldline | About quarterly | Higher retrieval fee, 90-day minimum |
| Archive | Less than yearly | Highest retrieval fee, 365-day minimum |

All four return data in milliseconds. The trade is a cheaper month against a dearer read, and early deletion is charged up to the minimum duration.

### Rules
- **Known pattern** (logs, backups): lifecycle rules by age. For example Standard, then Nearline at 30 days, Archive at 365 days, delete when retention ends.
- **Unknown pattern**: enable Autoclass on the bucket. It moves objects for you with no retrieval or early deletion fees, for a per-object management fee. Enabling it on an existing bucket has a one-time charge.
- Each transition is a billed operation per object. Moving millions of tiny objects can cost more than it saves, so combine them first.
- Add the `AbortIncompleteMultipartUpload` action. Unfinished uploads accumulate silently.
- Object versioning and soft delete keep deleted data billable. Limit old versions with a lifecycle rule. For temporary-data buckets, shorten or disable soft delete.
- Set cleanup policies on Artifact Registry repositories, and delete old disk snapshots.

## BigQuery

### On-Demand vs Editions
| Factor | On-demand | Editions (capacity) |
|--------|-----------|---------------------|
| You pay for | Bytes read by queries | Slots (compute) over time |
| Best for | Occasional queries, small teams, new projects | Steady or heavy workloads that need predictable cost |
| Main risk | One careless query reads a huge table | Paying for baseline slots nobody uses |
| Main control | Partitioning, maximum bytes billed, custom quotas | Maximum reservation size, low or zero baseline, autoscaling |

Compare using real history from `INFORMATION_SCHEMA.JOBS`. Check the edition feature table too: the lowest edition lacks some features, such as row-level and column-level security.

### Cost Reduction Strategies
- Partition large tables by date and set `require_partition_filter`. Cluster by the columns most often filtered.
- Select only needed columns. On a table that is not clustered, `LIMIT` does not reduce the bytes read.
- Set a hard limit on each query (here about 10 GB). Above it, the query fails without charge:
  ```
  bq query --use_legacy_sql=false --maximum_bytes_billed=10000000000 'SELECT ...'
  ```
- Use a dry run in CI to estimate bytes before a scheduled query ships.
- Set partition expiration on raw and staging data. Unmodified partitions move to a cheaper long-term storage rate by themselves.
- Compare logical and physical storage billing per dataset. Physical suits data that compresses well, but it also bills time travel and fail-safe data, so tables that are rewritten often can cost more.

## Operational Databases

- **Firestore**: reads, writes, deletes and storage are billed. Exempt fields you never query from indexing, because each index adds storage and slows writes. Use a TTL policy to remove expired documents. Those deletes are billed.
- **Bigtable**: nodes are billed whether busy or not. Use autoscaling with a minimum and maximum, and spread row keys, because one hot node wastes the others.
- **Cloud SQL**: size from measured use. High availability runs a standby that you also pay for: use it in production, not by default in development.

## Logs, Metrics and Network

### Observability
- Cloud Logging charges mainly for the volume stored in log buckets, plus retention beyond the default period. The `_Required` bucket is not charged.
- Add exclusion filters to the `_Default` sink for health checks, debug logs and successful static requests. Excluded entries cannot be recovered.
- Route logs kept only for compliance to Cloud Storage and exclude them from `_Default`, otherwise they are stored twice.
- Data Access audit logs and VPC Flow Logs can be very large. Enable them where security or compliance needs them, and sample flow logs. Excluding flow logs from Cloud Logging does not remove the charge for generating them.
- Avoid unbounded metric labels such as user ID. Sample traces.

### Data Transfer
- Traffic into Google Cloud is generally free. Traffic to the internet, between regions and between zones is generally charged.
- Keep compute, database, bucket and BigQuery dataset in the same region.
- Put Cloud CDN in front of cacheable content, and compress responses.
- Cloud NAT charges for data it processes. Large downloads from outside, such as public images on every build, add up: use Artifact Registry in the same region.
- Do not trade away production zone redundancy to save inter-zone traffic cost.

## Unit Cost

Total spend rising is not bad if business volume rises faster. Track one or two unit costs per product:

`cost per order = net cost of the checkout service / completed orders in the same period`

- Example: net cost goes from 1,000 to 1,200 while orders go from 10,000 to 15,000. Spend is up 20%, but cost per order falls from 0.10 to 0.08.
- Join the billing export with business data in BigQuery. Decide once how shared costs (network, logging, clusters) are divided, and write it down.
- State a target during design, for example in the NFR requirements, and check it after launch.

## Monthly Cost Optimization Checklist
- [ ] Review top 5 services by net cost, and the change since last month
- [ ] Review cost by team and environment, and the unlabelled share
- [ ] Work through FinOps hub recommendations, each with an owner and a date
- [ ] Delete idle resources (VMs, unattached disks, unused IP addresses, load balancers, snapshots, projects)
- [ ] Review commitment utilization, coverage and upcoming expiry
- [ ] Check storage classes, versions and lifecycle rules
- [ ] Review the most expensive BigQuery queries and GKE namespaces
- [ ] Review log volume and data transfer (inter-region, internet)
- [ ] Verify non-production schedules and scale to zero still work
- [ ] Update budgets and unit cost targets
