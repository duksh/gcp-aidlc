# Observability Patterns

Building visibility into system behaviour through metrics, logs, and traces to enable fast diagnosis and proactive detection.

## The Three Pillars of Observability

### 1. Metrics
Numeric measurements aggregated over time. Low cardinality, low cost, ideal for alerting and dashboards.
- **Types**: Counters (always increase), Gauges (can go up/down), Histograms (distribution of values).
- **Google Cloud**: Cloud Monitoring collects metrics from Google Cloud services without setup. Send custom metrics with OpenTelemetry or Managed Service for Prometheus, or count log entries with a log-based metric.
- Emit custom business metrics: orders placed per minute, payment failures per hour, sign-ups per day.

### 2. Logs
Timestamped records of discrete events. High cardinality, high volume.
- Use structured logging (JSON) with consistent fields: `timestamp`, `severity`, `requestId`, `service`, `message`. Cloud Logging reads `severity`, not `level`; with the wrong name, entries have no severity to filter or alert on.
- Correlate logs across services using a shared `requestId` or `traceId` propagated through headers.
- **Google Cloud**: Cloud Logging. Cloud Run and GKE send whatever the container writes to stdout and stderr. Set `logging.googleapis.com/trace` in the JSON to link a log entry to its trace.

### 3. Traces
End-to-end path of a request through multiple services. Shows latency breakdown and dependency relationships.
- **Google Cloud**: Cloud Trace stores the spans. Instrument the code with OpenTelemetry. Cloud Run already creates a trace for a small sample of incoming requests, but it does not see inside your code.
- Add custom spans for business logic, database queries, and external HTTP calls.
- Use the trace view to see service dependencies and identify latency bottlenecks.

## The Four Golden Signals (Google SRE)

Monitor these four signals for every service:

1. **Latency**: Time to serve a request. Measure as percentiles (p50, p95, p99). Track separately for successful and failed requests.
2. **Traffic**: Demand on the system. Requests per second for APIs, messages per second for queues, active connections for WebSocket.
3. **Errors**: Rate of failed requests. Include both explicit errors (5xx) and implicit errors (wrong responses, timeouts, retries).
4. **Saturation**: How full the system is. CPU utilization, memory usage, disk I/O, connection pool usage, Cloud Run instances vs maximum instances.

Metric types to start from:

| Signal | Metric type |
|--------|-------------|
| Traffic and errors, Cloud Run | `run.googleapis.com/request_count` (label `response_code_class`, for example `"5xx"`) |
| Latency, Cloud Run | `run.googleapis.com/request_latencies` (does not include container startup) |
| Cold starts, Cloud Run | `run.googleapis.com/container/startup_latencies` |
| Saturation, Cloud Run | `run.googleapis.com/container/instance_count` against maximum instances; `run.googleapis.com/container/max_request_concurrencies` |
| Traffic and latency at a global load balancer | `loadbalancing.googleapis.com/https/request_count` (label `response_code_class` is a number, for example `500`), `loadbalancing.googleapis.com/https/total_latencies` |
| Queue health, Pub/Sub | `pubsub.googleapis.com/subscription/oldest_unacked_message_age`, `pubsub.googleapis.com/subscription/num_undelivered_messages` |
| Saturation, Cloud SQL | `cloudsql.googleapis.com/database/cpu/utilization` |

## Cloud Monitoring Dashboards and Alerts

### Dashboard Design
- Start from the predefined dashboards for each Google Cloud service, then build one dashboard per service with golden signals at the top.
- Include dependency health: downstream service latency, database connections, queue depth.
- Use PromQL for derived metrics such as error rate (example below). Avoid Monitoring Query Language (MQL); Google no longer recommends it.
- Define dashboards in Terraform and keep the layout the same across services.

```
sum(rate({"run.googleapis.com/request_count", monitored_resource="cloud_run_revision", service_name="example-api", response_code_class="5xx"}[5m]))
/
sum(rate({"run.googleapis.com/request_count", monitored_resource="cloud_run_revision", service_name="example-api"}[5m]))
```

### Alerting Policy Configuration
- Alert on symptoms, not causes. Alert on "error rate > 1%" not "CPU > 80%".
- Reduce noise by combining conditions in one policy with the `AND` combiner, so it opens an incident only when all conditions are true. Use `AND_WITH_MATCHING_RESOURCE` when they must be true for the same resource. A policy with a PromQL condition can hold only that one condition, so combine the signals inside the query.
- Set a retest window, which is how long the condition must stay true. Google recommends at least 3 minutes, so a single spike does not page anyone.
- Attach notification channels: PagerDuty, Slack, email, webhook, or Pub/Sub for automation.
- Severity tiers: P1 (page on-call), P2 (Slack alert, fix within hours), P3 (ticket, fix within sprint). Set the policy's severity field (`CRITICAL`, `ERROR`, `WARNING`) to match.
- Create a snooze for planned maintenance instead of disabling the policy.

### Log-Based Metrics
Use a log-based metric when the event exists only in logs. It counts from the moment you create it, not earlier logs.

```
gcloud logging metrics create payment_failures \
  --description="Failed payments in example-api" \
  --log-filter='resource.type="cloud_run_revision" AND jsonPayload.event="payment_failed"'
```

Alert on it as `logging.googleapis.com/user/payment_failures`. Do not use customer or request IDs as labels; every new value creates a new time series.

## Distributed Tracing with OpenTelemetry and Cloud Trace

- Use the OpenTelemetry SDK for your language, and export with OTLP to the Telemetry API (`telemetry.googleapis.com`). Use an OpenTelemetry Collector when several services share the same export settings.
- Pass the W3C `traceparent` header on every outgoing call. For Pub/Sub, pass the trace context in message attributes, or the trace stops at the queue.
- Add span attributes for key dimensions: `order.status`, `region`, `tenant.tier`. Leave out personal data and request bodies.
- Set a sampling ratio in the SDK. The rate Cloud Run uses for its own request traces cannot be changed.
- Grant the service account `roles/telemetry.tracesWriter` so it can write spans.

## Log Queries

Use the Logs Explorer to find entries and Observability Analytics (formerly Log Analytics) to count and group them with SQL. SQL needs an upgraded log bucket (`--enable-analytics`), which cannot be undone. New logs are available at once; logs written before the upgrade are filled in later, which can take several days.

```
# Logs Explorer: errors for one service
resource.type="cloud_run_revision"
resource.labels.service_name="example-api"
severity>=ERROR

# Logs Explorer: requests that failed with a server error
resource.type="cloud_run_revision"
log_id("run.googleapis.com/requests")
httpRequest.status>=500
```

```sql
-- Observability Analytics: errors per hour
SELECT TIMESTAMP_TRUNC(timestamp, HOUR) AS hour, COUNT(*) AS errors
FROM `example-project.global._Default._AllLogs`
WHERE severity IN ('ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY')
GROUP BY hour
ORDER BY hour;

-- Observability Analytics: request count by status code
SELECT http_request.status AS status, COUNT(*) AS requests
FROM `example-project.global._Default._AllLogs`
WHERE http_request.status IS NOT NULL
GROUP BY status
ORDER BY requests DESC;
```

To find slow requests, start in Cloud Trace and open the logs linked to the slow trace.

## Trends and Anomalies

- Cloud Monitoring has no general "learn the normal range" switch for a metric. Use one of the options below.
- **Forecast condition**: alerts when a metric is predicted to cross a threshold. Good for things that fill up slowly: disk, memory, quota.
- **PromQL condition with a moving baseline**: compares the current value with its own recent average or standard deviation. Use it for latency and error rate with stable patterns. Check the lookback limit for PromQL alerting policies first.
- Combine these with static thresholds: baselines catch gradual drift, static thresholds catch acute failures.

## Log Aggregation and Retention

- In each project, Cloud Logging stores logs in log buckets. Admin Activity audit logs go to `_Required`, which keeps them 400 days and cannot be changed. Most other logs go to `_Default`, which keeps them 30 days unless you change it.
- Set retention per log bucket: 30 days for development, 90 days for staging, 1-3 years for production (or per compliance requirements).
- Route logs with sinks. Use Cloud Storage with a lifecycle rule for cheap long-term archive, and BigQuery for long-term analysis.
- With one project per environment, create an aggregated sink at the folder or organization to send logs to a central log bucket, and a metrics scope to chart several projects together.
- Exclude noisy, low-value logs with an exclusion filter on the sink. High log volume is a common source of surprise cost.

## Synthetic Monitoring

- **Uptime checks**: request a URL or port on a schedule from several locations. Use one for every public endpoint.
- **Synthetic monitors**: run a scripted test, stored as a Cloud Run function, on a schedule. Use them for critical user journeys: login, place order, view dashboard. Templates exist for Mocha tests, Puppeteer browser tests, and broken-link checks.
- Both run from Google-managed infrastructure outside your service; they detect issues before real users report them.
- Alert on failure with P1 severity; it means the user-facing path is broken. If you create a monitor with Terraform or the API, create its alerting policy too. Only the console adds one for you.
- Use a dedicated test account and mark its traffic, so it does not count as real orders or users.
