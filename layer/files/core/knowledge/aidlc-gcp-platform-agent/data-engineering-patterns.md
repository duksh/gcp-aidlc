# Data Engineering Patterns

Use this guide when a design moves, transforms or serves analytical data: ingestion, streaming, pipelines, a warehouse, or data governance.

Some products were renamed in 2026. Older names remain in commands, APIs and many articles:

| Current name | Earlier name | Still seen as |
|--------------|--------------|---------------|
| Managed Service for Apache Airflow | Cloud Composer | `gcloud composer` |
| Managed Service for Apache Spark | Dataproc, Serverless for Apache Spark | `gcloud dataproc` |
| Knowledge Catalog | Dataplex Universal Catalog | `gcloud dataplex` |

## Batch or Streaming

Ask how old the data may be when someone acts on it.

| Freshness needed | Pattern |
|------------------|---------|
| Hours or a day | Batch: files to Cloud Storage, load into BigQuery, transform with SQL |
| Minutes | Frequent small batches, or Datastream for database changes |
| Seconds | Streaming: Pub/Sub into BigQuery, through Dataflow only if needed |

Choose batch when both would do. It is cheaper, easier to test and easier to re-run. A dashboard read each morning does not need a stream.

## Reference Flow

```
Events:    producers -> Pub/Sub -> BigQuery subscription ------> BigQuery raw
                              \--> Dataflow (when needed) ----/
Files:     partners  -> Cloud Storage landing -> load job -----> BigQuery raw
Databases: Cloud SQL and others -> Datastream -----------------> BigQuery raw

BigQuery raw -> Dataform or dbt -> BigQuery curated -> BI, ML, applications
```

- **BigQuery subscription**: Pub/Sub writes straight to a table, with no pipeline to run. Use it when messages match the table and need little change.
- **Dataflow** (Apache Beam): use it for windows, joins between streams, enrichment, or complex parsing. Look for a Google-provided template before writing code.
- **Raw, then curated**: keep raw data as it arrived and never edit it. You can then fix a bug and rebuild. Use separate datasets, and give analysts access to curated data only.
- **Contract**: define the event schema (Avro or Protocol Buffers) in Pub/Sub, with a named owner. Add optional fields. Do not rename or remove fields in place. Add the BigQuery column before publishing a new field, or messages that carry it are not written.

## Cloud Storage Landing Zone

- One bucket per environment, in the same location as the BigQuery dataset, with uniform bucket-level access and public access prevention
- Paths that say source and date: `gs://example-shop-prod-landing/orders/dt=2026-01-31/`
- Load only complete files. Have the sender write a manifest or marker file last.
- Prefer Avro or Parquet to CSV: they carry types and load faster
- Files that fail go to a `rejected/` prefix with the reason. Never drop them silently.
- Lifecycle rule: move to a colder class or delete once the replay period has passed

## SQL Transformation

- **Dataform** is built into BigQuery and needs no servers. It gives you SQL in Git, dependencies between tables, incremental tables, tests (called assertions) and schedules. Use it by default.
- **dbt** is a good choice when the team already knows it or needs its packages. Host and schedule it yourself, for example as a Cloud Run job, or pay for the vendor's hosted service.
- Pick one, not both. Review SQL in pull requests, and test against a development dataset.

## Orchestration

| Need | Choice |
|------|--------|
| Run SQL transformations in order on a schedule | Dataform workflow configuration |
| Start one job on a schedule | Cloud Scheduler with a Cloud Run job |
| Chain a few API calls or jobs with retries | Workflows (serverless, pay per step) |
| Many dependent pipelines, backfills, Airflow operators | Managed Service for Apache Airflow |

An Airflow environment is billed while it runs, even when no pipeline is active. Do not create one for two or three simple jobs. Airflow should start work in BigQuery or Dataflow, not process data on its own workers.

## Spark and Hadoop

- Use Managed Service for Apache Spark for existing Spark code, Spark libraries, or a Hadoop migration.
- Prefer the serverless deployment. If you need a cluster, create it for the job and delete it after. Keep data in Cloud Storage, not on cluster disks.
- For new transformations that SQL can express, use BigQuery.

## Change Data Capture

Datastream copies changes from operational databases such as PostgreSQL, MySQL, SQL Server and Oracle to BigQuery or Cloud Storage. Check the source list for versions and limits.

- **Merge** mode keeps a current copy and needs a primary key. A table without one is written as append-only. **Append-only** mode keeps every change as history, and can contain duplicates.
- The staleness limit trades freshness for cost: fresher data means more merge work.
- Prepare the source: replication settings, a least-privilege user, private connectivity, and enough log retention to survive a stream outage.
- For PostgreSQL, watch the replication slot. A stopped stream can fill the source disk with log files.
- The copied tables expose the application's internal schema. Put curated tables between them and the consumers.

## BigQuery Table Design

- **Partition** large tables by the date most queries filter on, and set `require_partition_filter`. Prefer daily partitions. Use monthly when days are small.
- **Cluster** by the columns most often filtered or joined, most important first.
- Filter the partition column with a constant or a parameter. Wrapping it in a function can stop BigQuery from skipping partitions.
- Set partition expiration to match the retention policy.
- Dataset location cannot be changed after creation. Choose it with data residency in mind.
- Keep repeated child data, such as order lines, in nested columns when it is always read with its parent.

## Governance and Access

- **Knowledge Catalog** gives search, business descriptions and data lineage across data sources, plus profiling and data quality scans of tables. Every curated table needs an owner, a description and a classification.
- **Dataset access**: grant IAM roles to groups on datasets, not project-wide. One service account per pipeline.
- **Column-level security**: protect sensitive columns with policy tags or data policies. Masking lets people query a table without seeing the values.
- **Row-level security**: a row access policy limits which rows a group sees, for example one country. The policy does not reduce the partitions read, so queries still need a partition filter.
- **Authorized views** share a safe subset without granting access to the source tables.
- Find personal data with Sensitive Data Protection. Remove or tokenize it before the curated layer when consumers do not need it.
- Deletion requests must reach raw files, raw tables and backups. Design for this at the start.

## Data Quality

Check at three points: on arrival (schema, required fields), after transformation (rules), and before publishing (compare with the last good run).

- Unique keys, required values, allowed values, valid references
- **Freshness**: is the newest record recent enough?
- **Volume**: is the row count far from normal?
- **Reconciliation**: do totals match the source system?

Use Dataform assertions or dbt tests in the pipeline, and data quality scans for tables produced elsewhere. A failed critical check stops publication and alerts the owner. Yesterday's correct data is better than today's wrong data.

## Correctness: Duplicates, Late Data, Failure, Replay

**Duplicates.** Assume at-least-once delivery. BigQuery subscriptions can write a message twice, and publishers can send it twice. Give each event a unique ID and an event time, and make every step safe to repeat:

```sql
MERGE `example-shop-prod.curated.orders` AS t
USING (
  SELECT order_id, status, amount, event_time
  FROM `example-shop-prod.raw.order_events`
  WHERE publish_time >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 3 DAY)
  QUALIFY ROW_NUMBER() OVER (
    PARTITION BY order_id ORDER BY event_time DESC, publish_time DESC) = 1
) AS s
ON t.order_id = s.order_id
WHEN MATCHED AND s.event_time > t.event_time THEN
  UPDATE SET status = s.status, amount = s.amount, event_time = s.event_time
WHEN NOT MATCHED THEN
  INSERT (order_id, status, amount, event_time)
  VALUES (s.order_id, s.status, s.amount, s.event_time);
```

Running this twice gives the same result. `publish_time` is a column the BigQuery subscription fills when `write_metadata` is on. Partition the raw table by it. If the target table requires a partition filter, add one to the `ON` clause that covers every date the batch can touch: a filter that is too narrow inserts existing orders again. For batch, replace a whole partition instead of appending to it.

**Late data.** Record both event time and arrival time. Reprocess a few recent days on every run, as above. In Dataflow, set allowed lateness: without it, late records can be dropped from a window. Tell users when a figure becomes final.

**Dead-letter topics.** Set one on Pub/Sub subscriptions, including BigQuery subscriptions, so a bad message does not retry until it expires and is lost. Then:
- Grant the Pub/Sub service agent permission to publish to the dead-letter topic and to subscribe to the source subscription
- Add a subscription to the dead-letter topic, or its messages are lost
- Alert when it is not empty, and write down how to fix and resend
- Also alert on the oldest unacknowledged message. If a BigQuery subscription loses permission or its table, messages wait in the backlog and do not go to the dead-letter topic.
- With Dataflow, do not use the Pub/Sub dead-letter topic. Send bad records to a separate output inside the pipeline.

**Replay.** Decide how far back you must be able to rebuild.
- Pub/Sub: turn on topic message retention, then `gcloud pubsub subscriptions seek SUBSCRIPTION --time=TIME`. Do not seek a subscription while a Dataflow job is reading it: drain or cancel the job first. Replayed messages keep their original `publish_time`, so widen the time window in the `MERGE` for that run.
- Files and tables: re-run from Cloud Storage or the raw dataset
- Test a replay before launch. It proves the pipeline is safe to repeat.

## Monitoring

Alert on what users notice: data freshness, oldest unacknowledged Pub/Sub message, Dataflow data freshness, failed runs, dead-letter count. Agree a freshness target (SLO) for each curated dataset.

## Cost Controls

- BigQuery: maximum bytes billed on queries, custom quotas on the project, a maximum on reservations. See `cost-optimization-patterns.md`.
- Dataflow: set maximum workers. Streaming jobs run all day, so check that a BigQuery subscription would not do. For batch that can wait, use Flexible Resource Scheduling (FlexRS).
- At-least-once mode in Dataflow costs less when the destination removes duplicates anyway.
- Stop development streams and clusters when unused. Only Airflow environments created in development mode can hibernate. Save a snapshot of any other and delete it. Label pipelines and BigQuery jobs with `team` and `service`.

## Checklist
- [ ] Freshness target agreed, and batch ruled out before choosing streaming
- [ ] Raw data kept unchanged, with a retention period and an owner
- [ ] Event schemas defined, with a rule for changes
- [ ] Every step safe to run twice; late data policy written down
- [ ] Dead-letter handling, alerts and a tested replay
- [ ] Large tables partitioned and clustered, with a required partition filter
- [ ] Personal data classified, with column and row access tested using a real user role
- [ ] Quality checks block publication
- [ ] Maximum bytes billed, maximum workers and budgets set
