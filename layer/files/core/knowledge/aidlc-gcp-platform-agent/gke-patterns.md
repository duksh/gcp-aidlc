# GKE Patterns

Use this guide when a design may need Kubernetes, or when you design, review or troubleshoot a workload on Google Kubernetes Engine (GKE).

## Cloud Run or GKE

Start with Cloud Run. Move to GKE when you can name the Kubernetes feature you need.

| Need | Choice |
|------|--------|
| HTTP, gRPC or WebSocket service, scheduled job, queue or Pub/Sub worker | Cloud Run (services, jobs, worker pools) |
| Scale to zero with no cluster to run | Cloud Run |
| Custom TCP or UDP protocols exposed outside the VPC network | GKE |
| StatefulSets, operators, custom resources, or a vendor product shipped as a Helm chart | GKE |
| Fine control over scheduling, node hardware or in-cluster networking | GKE |
| "We might need Kubernetes later" | Cloud Run. The same container image can move to GKE. |

GKE adds ongoing work: version upgrades, manifests, cluster security and capacity. Make sure a team owns it.

## Autopilot or Standard

| | Autopilot (default) | Standard |
|---|---|---|
| Nodes | Google manages them | You manage node pools |
| Billing | Pod resource requests for general-purpose workloads | Nodes, used or not |
| Security | Hardened settings enforced | You configure and maintain them |
| Limits | No SSH to nodes, privileged containers blocked by default | Full node access |

Use Standard only for a named reason, such as a privileged node agent that Autopilot does not allow, or a custom node configuration. Record the reason in an ADR. A Standard cluster can also run selected workloads in Autopilot mode through ComputeClasses.

## Cluster Baseline

- **Regional**: use regional clusters in production. The control plane is replicated across zones. Autopilot is always regional. A zonal cluster cannot be converted later.
- **Release channel**: Regular is a sensible default. Put development on the same channel or a faster one, so problems show up there first.
- **Maintenance window**: a recurring quiet period long enough to finish an upgrade. Use maintenance exclusions for business freezes. They delay upgrades and do not cancel mandatory ones.
- **Private nodes**: no external IP addresses on nodes. Use Cloud NAT if Pods must reach the internet.
- **Control plane access**: use the DNS-based endpoint, which checks IAM, and turn off the IP-based endpoints. If you need IP access, restrict it with authorized networks. Connect with `gcloud container clusters get-credentials CLUSTER --location=REGION --dns-endpoint`.
- **Node service account**: a dedicated service account with `roles/container.defaultNodeServiceAccount` and read access to Artifact Registry, never the default Compute Engine one.
- **IP ranges**: plan Pod and Service ranges for growth. They are hard to change later.
- **Clusters**: one per environment, each in its own project, created with Terraform (`google_container_cluster`).

## Workload Identity Federation for GKE

Pods call Google Cloud APIs as their Kubernetes ServiceAccount. No key files. It is always on in Autopilot. In Standard, enable it on the cluster and on every node pool.

Give each workload its own ServiceAccount, then grant that identity access to exactly what it needs:

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: orders-api
  namespace: orders
```

```hcl
data "google_project" "this" {
  project_id = "example-shop-prod"
}

resource "google_storage_bucket_iam_member" "orders_read" {
  bucket = "example-shop-prod-invoices"
  role   = "roles/storage.objectViewer"
  member = join("", [
    "principal://iam.googleapis.com/projects/${data.google_project.this.number}",
    "/locations/global/workloadIdentityPools/${data.google_project.this.project_id}.svc.id.goog",
    "/subject/ns/orders/sa/orders-api",
  ])
}
```

Set `serviceAccountName: orders-api` in the Pod spec. Client libraries then find the credentials by themselves.

- The first part of the member uses the project **number**, the pool name uses the project **ID**. Mixing them up is a common cause of "permission denied".
- The identity is namespace plus name. The same pair in another cluster of the same project is the same identity.
- Some Google Cloud APIs do not accept this identity directly. For those, let the Kubernetes ServiceAccount impersonate a dedicated IAM service account.
- Pods with `hostNetwork: true` do not get this identity.

## Workload Settings

- **Requests**: set CPU and memory requests on every container, from measurements. They drive scheduling, autoscaling and Autopilot cost.
- **Limits**: set the memory limit equal to the request, so a Pod is not killed when the node runs short. Add a CPU limit only if you need to contain a noisy workload, because CPU limits throttle.
- **Startup probe**: for slow starters, so liveness does not kill them early.
- **Readiness probe**: can this Pod take traffic now? Failing removes it from the Service.
- **Liveness probe**: is the process stuck? Failing restarts it. Never check a database or other dependency here: one outage would restart every Pod.
- **Graceful shutdown**: handle SIGTERM, finish requests, and keep the work inside `terminationGracePeriodSeconds`. Spot Pods get much less time.
- **Replicas**: at least 2 in production (3 for critical services) with topology spread constraints across zones.
- **PodDisruptionBudget (PDB)**: one per production service. It must allow at least one eviction. `minAvailable` equal to the replica count blocks node drains.
- **Images**: deploy by digest from Artifact Registry, not by a moving tag.
- **Secrets**: keep them in Secret Manager. Read them from code or mount them with the GKE Secret Manager add-on. Do not commit Secret manifests.

## Scaling

| Layer | Tool | Notes |
|-------|------|-------|
| More Pods | Horizontal Pod Autoscaler (HPA) | Scale on CPU, or better on a demand metric such as requests per second or queue length |
| Bigger Pods | Vertical Pod Autoscaler (VPA) | Start with recommendations only (`updateMode: "Off"`) |
| More nodes | Automatic in Autopilot; cluster autoscaler and node pool auto-creation in Standard | Set maximums |

- Do not let HPA and VPA both act on CPU or memory for one workload.
- HPA percentages are relative to requests, so wrong requests mean wrong scaling.
- New nodes take time to start. For sudden spikes keep spare replicas, or low-priority placeholder Pods that give up their space.
- Cap HPA maximum replicas at what the database and other dependencies can take.
- Use Spot Pods for batch and other interruptible work, never for the only replica.

## Networking

- **Gateway API** is the preferred way to expose HTTP services. The platform team owns the `Gateway`, and application teams own their `HTTPRoute`. Use GatewayClass `gke-l7-global-external-managed` for a global external load balancer. It is on by default in Autopilot. In Standard, set `--gateway-api=standard` if it is off.
- Attach Cloud Armor through a `GCPBackendPolicy`, and Identity-Aware Proxy the same way for internal tools.
- The load balancer expects a 200 from `GET /`. If the application answers elsewhere, add a `HealthCheckPolicy`.
- **Network policy**: by default every Pod can reach every other Pod. Start each namespace with a default-deny policy, then allow what is needed. Autopilot always enforces policies. In Standard, use GKE Dataplane V2.
- With default-deny egress, still allow DNS and the metadata server (`169.254.169.254/32`, ports 80 and 8080 with Dataplane V2). Without the second, Workload Identity Federation fails.

## Security

- **Pod Security admission**: label each application namespace. Start with `warn` and `audit`, fix the findings, then enforce:
  ```yaml
  metadata:
    labels:
      pod-security.kubernetes.io/enforce: restricted
  ```
  Use `baseline` where a workload cannot meet `restricted` yet.
- **Binary Authorization**: allow only images from your Artifact Registry repositories, or images your pipeline signed. It needs two things: the cluster setting (`PROJECT_SINGLETON_POLICY_ENFORCE`) and a project policy. The policy allows everything until you change it. Begin in dry-run mode and read the audit logs before enforcing.
- **Access**: use IAM to reach the cluster and Kubernetes RBAC for rights inside a namespace. Grant to Google Groups, not to individuals. Avoid `cluster-admin`.
- Run as non-root with a read-only root filesystem, and drop Linux capabilities.

## Upgrades

- GKE upgrades the control plane first, then the nodes. Every node upgrade restarts Pods, so replicas, PDBs and graceful shutdown must already work.
- During a surge upgrade GKE respects PDBs for up to one hour per node, then evicts the remaining Pods.
- Autopilot always uses surge upgrades. Standard also offers blue-green node pool upgrades, which are safer for sensitive workloads but need extra capacity.
- Order: development, staging, production, with time between them. Check removed Kubernetes APIs in the GKE deprecation insights before each minor version.

## Namespaces and Cost Allocation

- One namespace per application or team, not `default`. It is the unit for RBAC, network policy, quota and cost.
- Add a `ResourceQuota` so one team cannot use the whole cluster, and a `LimitRange` for default requests.
- Enable GKE cost allocation. Cost by namespace and label then appears in the detailed Billing export to BigQuery, starting from the day you enable it.
- Namespaces are not a hard security boundary. Use separate clusters or projects for environments and for tenants that do not trust each other.

## Failure Signs and First Checks

| Sign | Check first |
|------|-------------|
| Pod `Pending` | `kubectl describe pod` events: requests too large, quota reached, no matching node, zone-bound volume |
| `ImagePullBackOff` | Image path and digest; Artifact Registry Reader role on the node service account; Cloud NAT for images from outside |
| `CrashLoopBackOff` | `kubectl logs --previous`; missing configuration or secret; liveness probe too strict |
| `OOMKilled` | Memory limit against real use; memory leak |
| 403 from a Google Cloud API | `serviceAccountName`, namespace, project number versus ID, role, egress to the metadata server |
| 502 or 503 at the load balancer | Readiness, `HealthCheckPolicy`, `HTTPRoute` status, shutdown shorter than connection draining |
| HPA does not scale | Missing requests, metric not available, maximum replicas reached, no room for nodes |
| Upgrade stuck or slow | PDB that allows no eviction, single replica, maintenance window too short |
| `kubectl` cannot connect | Control plane endpoint settings, IAM role, authorized networks |

## Checklist
- [ ] ADR explains why GKE and not Cloud Run, and why Standard if not Autopilot
- [ ] Regional cluster, release channel, maintenance window, private nodes, restricted control plane access
- [ ] One ServiceAccount per workload with least-privilege IAM, no key files
- [ ] Requests, probes, PDB, zone spread and graceful shutdown on every production workload
- [ ] HPA maximums agreed with database and dependency limits
- [ ] Default-deny network policy, Pod Security labels, Binary Authorization
- [ ] Namespaces with quota, labels and cost allocation enabled
- [ ] Backup for GKE for stateful workloads, with a tested restore
- [ ] Upgrade tested in staging before production
