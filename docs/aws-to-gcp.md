# AWS to Google Cloud

A map for people who know one and are learning the other. "Closest" matters: these services do
similar jobs, and they do not behave the same. The last section covers the differences that bite.

## Services

| Job | AWS | Closest on Google Cloud |
| --- | --- | --- |
| Separate environments | Account | Project, grouped in folders |
| Infrastructure as code | CDK, CloudFormation | Terraform |
| Run a container | ECS on Fargate, App Runner | Cloud Run |
| Kubernetes | EKS | GKE |
| Functions | Lambda | Cloud Run functions |
| Virtual machines | EC2, Auto Scaling group | Compute Engine, managed instance group |
| Container images | ECR | Artifact Registry |
| Object storage | S3 | Cloud Storage |
| Relational database | RDS, Aurora | Cloud SQL, AlloyDB, Spanner |
| NoSQL database | DynamoDB | Firestore, Bigtable |
| Data warehouse | Redshift, Athena | BigQuery |
| Publish and subscribe | SNS with SQS | Pub/Sub |
| Task queue | SQS | Cloud Tasks |
| Event routing | EventBridge | Eventarc |
| Orchestration | Step Functions | Workflows |
| Load balancer, CDN | ALB, CloudFront | Cloud Load Balancing, Cloud CDN |
| Web firewall | AWS WAF, Shield | Cloud Armor |
| DNS | Route 53 | Cloud DNS |
| Secrets, keys | Secrets Manager, KMS | Secret Manager, Cloud KMS |
| Logs, metrics, traces | CloudWatch, X-Ray | Cloud Logging, Cloud Monitoring, Cloud Trace |
| Audit trail | CloudTrail | Cloud Audit Logs |
| Threats and posture | GuardDuty, Security Hub | Security Command Center |
| Build and deploy | CodeBuild, CodePipeline | Cloud Build, Cloud Deploy |
| Cost analysis | Cost Explorer, Cost and Usage Report | Billing reports, Billing export to BigQuery |
| Commitments | Savings Plans, Reserved Instances | Committed use discounts |
| Interruptible machines | Spot Instances | Spot VMs |
| Recommendations | Trusted Advisor, Compute Optimizer | Recommender, FinOps hub |

## Differences that bite

**A project is not quite an account.** Projects are quick to create, so it is normal to have many. A
simple start is one per environment: `example-shop-dev`, `example-shop-staging`, `example-shop-prod`.
Deleting a project shuts down everything in it.

**The network is global.** On AWS a VPC lives in one region. On Google Cloud one VPC network covers all
regions, and each subnet belongs to one region.

**There are no security groups.** Firewall rules belong to the network. They pick their targets by
service account or tag. For example: allow port 5432 to machines that run as `db-sa` from machines
that run as `api-sa`.

**Roles work the other way round.** On AWS a workload assumes a role that carries policies. On Google
Cloud a workload runs as a service account, and you grant that account a role on a resource.

**Permissions are inherited.** A role given on a folder reaches every project inside it. Grant as low
down as you can.

**Labels and tags are different things.** Labels are for sorting costs. Tags are for rules, such as "only
resources tagged `prod` need this policy".

**A budget is an alarm, not a brake.** It tells you about spending. It does not stop it.

**Pub/Sub does two jobs.** A topic with several subscriptions replaces SNS plus several SQS queues.
