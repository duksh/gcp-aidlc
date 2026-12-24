# Deployment Strategies

Patterns for releasing software safely with minimal risk to users and the ability to roll back quickly.

## Blue/Green Deployment

**How it works**: Maintain two identical environments (blue = current, green = new). Deploy the new version to green. Switch traffic from blue to green at the load balancer or DNS level. Keep blue running as an instant rollback target.

**Google Cloud Implementation**:
- Cloud Run: Deploy the new revision with `--no-traffic --tag=green`, test it at its tagged URL, then move all traffic. Both revisions live in one service, so there is no second environment to build.
- GKE: Run two Deployments, each with its own Service, and change the backend weights in a Gateway API `HTTPRoute`.
- Managed instance groups: Run two groups, each behind its own backend service, and change the weights in the Application Load Balancer URL map.

```
gcloud run deploy example-api --region=europe-west1 --image=IMAGE_URL --no-traffic --tag=green
gcloud run services update-traffic example-api --region=europe-west1 --to-tags=green=100
```

**Advantages**: Instant rollback (repoint to blue), full environment validation before switch.
**Drawbacks**: Double infrastructure cost during deployment window on GKE and managed instance groups; on Cloud Run an idle revision can scale to zero. Database schema must be backward-compatible.

## Canary Releases

**How it works**: Route a small percentage of traffic (1-5%) to the new version. Monitor error rates, latency, and business metrics. Gradually increase traffic if healthy; roll back if anomalies are detected.

**Google Cloud Implementation**:
- Cloud Run and GKE: Use the Cloud Deploy canary strategy. You list the percentages, for example 10 then 50, and Cloud Deploy adds the final 100% phase. The first release to a target goes straight to 100%, because there is no older version to share traffic with.
- Checks between phases: Add a Cloud Deploy `verify` job (runs your test container) or an analysis job (fails the rollout if a Cloud Monitoring alerting policy fires). Setting analysis for each phase separately needs a custom canary.
- Cloud Run without Cloud Deploy: `gcloud run services update-traffic example-api --to-revisions=REVISION=5`. Traffic is split per request, so one user can see both versions.
- Managed instance groups: `gcloud compute instance-groups managed rolling-action start-update` with `--canary-version` updates a share of the instances. The traffic share only roughly matches the instance share. For exact percentages, use two groups and URL map weights.

**Advantages**: Limits blast radius. Detects issues with real traffic before full rollout.
**Drawbacks**: Requires robust monitoring. Stateful services need careful handling.

## Rolling Updates

**How it works**: Replace instances/tasks in batches. New version replaces a subset while the rest continue serving. Repeat until all instances run the new version.

**Google Cloud Implementation**:
- GKE: Default for a Deployment. Configure `maxSurge` and `maxUnavailable`, and set readiness probes so traffic waits for a healthy pod.
- Managed instance groups: Configure `--max-surge` and `--max-unavailable`, with health checks so autohealing and the rollout agree on what is healthy.
- Cloud Run: There are no batches to configure. By default a new revision takes all traffic once it is ready. Use a canary if you want a gradual change.

**Advantages**: No extra infrastructure cost. Gradual rollout.
**Drawbacks**: Mixed versions during deployment (ensure backward compatibility). Slower rollback (redeploy the previous version).

## A/B Testing

**How it works**: Route specific user segments to different versions based on attributes (user ID, region, account type). Measure business outcomes (conversion, engagement) to decide which version wins.

**Distinction from canary**: A/B testing serves different experiences intentionally for experimentation; canary is a deployment safety mechanism.

**Google Cloud Implementation**: Google Cloud has no managed service that runs a server-side experiment and calculates the statistics. Choose the version with a feature flag, or route on a header or cookie with an Application Load Balancer URL map. Send an event for each exposure and outcome to BigQuery, and analyse the result there. For mobile and web apps, Firebase A/B Testing covers both parts.

## Feature Flags

**How it works**: Deploy code with features wrapped in conditional flags. Toggle features on/off without redeployment.

**Google Cloud Implementation**:
- **App Lifecycle Manager feature flags**: Managed flags read through the OpenFeature SDK, with targeting rules, gradual rollout, and percentage splits for boolean flags. In Preview when this guide was written; check the launch stage before you use it in production.
- **Parameter Manager**: Stores versioned configuration that the application reads at runtime. Good for a simple on/off switch. It has no percentage rollout or automatic rollback; your code must provide those.
- **Firebase Remote Config**: Flags for mobile and web clients.
- Read flags through OpenFeature so you can change provider without changing application code.

**Best Practices**:
- Use feature flags for incomplete features merged to main (trunk-based development enabler).
- Clean up flags after full rollout; stale flags become technical debt.
- Categorize flags: release flags (temporary), ops flags (kill switches), experiment flags (A/B tests).
- Never put secrets or sensitive config in feature flags.

## Rollback Strategies

### Automated Rollback
- Create Cloud Monitoring alerting policies on error rate, latency p99, and 5xx count.
- Cloud Deploy: When a verify or analysis job fails, the rollout fails. Add a repair automation (`repairRolloutRule`) to retry, then roll back to the last successful release. Without this rule, a failed rollout stops and waits for a person.
- An alerting policy on its own does not roll anything back. Outside Cloud Deploy, send the alert to Pub/Sub and let a Cloud Run function move the traffic.

### Manual Rollback
- Keep the previous artifact (container image) in Artifact Registry and deployable. Check that cleanup policies do not delete it.
- Cloud Run: `gcloud run services update-traffic example-api --to-revisions=PREVIOUS_REVISION=100`. This takes effect without a new deployment.
- Cloud Deploy: `gcloud deploy targets rollback prod --delivery-pipeline=example-api --region=europe-west1`. This needs the `clouddeploy.rollouts.rollback` permission. If you use custom roles, add it before an incident.
- Managed instance groups: Start a new rolling update that uses the previous instance template.
- After a manual traffic change on Cloud Run, traffic stays pinned to the named revision. Run `--to-latest` when you are ready for new deployments to receive traffic again.
- If Terraform manages the image or traffic settings, update the code too, or the next `terraform apply` undoes the rollback.
- Document the rollback procedure as a runbook: which commands, in what order, who approves.
- Practice rollbacks regularly; an untested rollback is not a rollback plan.

## Database Migration During Deployment

The hardest part of zero-downtime deployment is schema changes. Follow the **expand-contract** pattern:

1. **Expand**: Add new columns/tables/indexes. Do not remove or rename existing ones. Deploy application code that writes to both old and new schemas.
2. **Migrate**: Backfill data from old schema to new schema.
3. **Contract**: After all application versions use the new schema, remove old columns/tables in a later release.

Never run destructive schema changes (DROP COLUMN, rename) in the same deployment as the application change.

## Zero-Downtime Deployment Checklist

- [ ] Load balancer health checks configured with appropriate thresholds
- [ ] Connection draining enabled on load balancer backend services (30-120 seconds)
- [ ] Graceful shutdown handling in application (on SIGTERM, finish in-flight requests and close DB connections; Cloud Run allows 10 seconds)
- [ ] Database schema changes are backward-compatible
- [ ] Rollback plan tested and documented
- [ ] Monitoring and alerting policies in place before deployment starts
- [ ] Pre-deployment smoke tests pass in staging

## Deployment Windows and Freeze Periods

- Define standard deployment windows (e.g., Tuesday-Thursday 10:00-16:00 local time) when the team is available to monitor.
- Enforce code freeze periods during high-traffic events (Black Friday, product launches) or compliance windows (end of fiscal quarter).
- Emergency hotfixes bypass freeze periods but require incident commander approval and post-deployment review.
- Automate freeze enforcement in the pipeline (reject deployments outside approved windows unless override flag is set). In Cloud Deploy, use a deploy policy with a `rolloutRestriction` rule and time windows. If the rule lists no actions, it blocks every action, including rollback. For an emergency, give a few people the `clouddeploy.deployPolicies.override` permission; they pass `--override-deploy-policies` to the rollback command.
