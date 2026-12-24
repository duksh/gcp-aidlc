# Data Modelling Patterns

Guidance for designing data models across relational and NoSQL databases, with emphasis on Cloud SQL, Firestore and Bigtable.

## Relational vs NoSQL — When to Choose

| Factor | Relational (Cloud SQL, AlloyDB, Spanner) | Documents (Firestore) | Wide-column (Bigtable) |
|--------|------------------------|------------------|------------------|
| Access patterns | Ad-hoc, complex joins | Known queries on indexed fields | Reads by row key, prefix or range |
| Transactions | Full ACID | ACID across documents | Single row only |
| Consistency | Strong (read replicas lag) | Strong by default | Strong in one cluster; eventual by default once replicated |
| Scale model | Vertical plus read replicas; Spanner scales horizontally | Horizontal, automatic | Horizontal, by adding nodes |
| Schema | Fixed, enforced at DB level | Flexible, enforced in application | Column families fixed, columns flexible |
| Cost model | Provisioned capacity and storage | Reads, writes and storage | Nodes and storage |

Choose relational when you need complex reporting, ad-hoc queries, or multi-table transactions; start with Cloud SQL. Choose Firestore when access patterns are well-defined and you want no servers to run. Choose Bigtable only for very high throughput on simple key lookups, such as time series or event history. Send large analytical queries to BigQuery, not to the operational database.

## Normalization Forms (Relational)

- **1NF**: Eliminate repeating groups; every column holds atomic values.
- **2NF**: Remove partial dependencies; every non-key column depends on the full primary key.
- **3NF**: Remove transitive dependencies; non-key columns depend only on the primary key, not on other non-key columns.
- **BCNF**: Every determinant is a candidate key.
- Normalize to 3NF for transactional systems. Denormalize selectively for read-heavy workloads (materialized views, read replicas).

## Firestore Document Design

Firestore stores documents in collections, and a document can have its own subcollections. Give each entity type its own collection: queries use field indexes, so there is no need to overload keys or put every type in one table.

**Process**:
1. List all entities and their relationships (user, order, order-item, payment).
2. Document every access pattern with the query it must serve.
3. Place each entity: embed small, bounded data read with its parent; use a subcollection for lists that grow (`users/{userId}/orders/{orderId}`); use a root collection for entities queried on their own.
4. Define the composite indexes those queries need, and keep them in Terraform (`google_firestore_index`).

**Key Design Rules**:
- Use automatic document IDs, or IDs with random leading characters. Sequential IDs (`order-1001`, `order-1002`) send all writes to one place and create a hotspot.
- Standard edition queries cannot join. Copy the few fields a screen needs (such as `customerName` on an order), and decide what updates the copy. Enterprise edition can join with Pipeline operations.
- Use a transaction or batched write when several documents must change together.
- Deleting a document does not delete its subcollections; delete those explicitly.

**Bigtable**: one row key serves one main query. Lead with a high-cardinality value and put time later (`device#4711#20240115`); a key that starts with a timestamp or sequential number creates a hotspot.

## Entity-Relationship Modelling

- Start with a conceptual ER diagram: entities, attributes, relationships (1:1, 1:N, M:N).
- For M:N relationships in Firestore, use a root collection of link documents holding both IDs (`enrollments` with `studentId` and `courseId`), so it can be queried from either side.
- For relational databases, use a join table with foreign keys to both sides.
- Document cardinality and optionality; they drive schema decisions.

## Index Design

**Firestore**:
- Standard edition indexes every field by default and refuses a query that has no index. Queries that combine filters or sort on several fields usually need a composite index, which you define.
- Enterprise edition creates no indexes by default; a query without one scans the collection, so it gets slower and costs more as data grows.
- Exempt fields you never query from automatic indexing, above all timestamps on busy collections: an indexed field that always increases limits the write rate.
- `orderBy` leaves out documents that lack the field; write a default value when they must appear.

**Bigtable**: only the row key is indexed. For another query, use a continuous materialized view as an asynchronous secondary index, or write a second table with a different key.

**Relational B-tree Indexes**:
- Index columns that appear in WHERE, JOIN, and ORDER BY clauses.
- Use composite indexes for multi-column queries; put the most selective column first.
- Avoid over-indexing; each index slows writes and consumes storage.
- Use EXPLAIN to validate query plans use the intended index.

## Schema Versioning

- Add a `schemaVersion` attribute to every document (Firestore) or a `schema_version` column (relational).
- Application code handles backward-compatible reads across versions.
- For relational, use migration tools (Flyway, Liquibase) with numbered, idempotent scripts.
- Never drop columns in production without a deprecation period; add new columns as nullable first.

## Data Migration Strategies

- **Dual-write**: Write to old and new stores simultaneously during transition. Complex but zero-downtime.
- **ETL batch migration**: Export, transform, load. Use for one-time moves with a maintenance window.
- **Change data capture (CDC)**: Stream changes from source to target. Best for live migrations. Use Database Migration Service to move a database into Cloud SQL or AlloyDB, Datastream to replicate relational changes to BigQuery or Cloud Storage, Firestore triggers through Eventarc, and Bigtable change streams through Dataflow. Firestore events can arrive twice and out of order, so make the consumer idempotent.
- Always run migration with a dry-run/validation pass before committing. Compare row counts and checksums.
