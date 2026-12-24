# Regulatory Frameworks

Overview of major compliance frameworks, their requirements, and practical implementation guidance for cloud-native applications on Google Cloud.

> This guide helps you plan. It is not legal advice. Confirm the requirements with your assessor, auditor, or lawyer.

## What Google Cloud Covers and What You Cover

Google's certifications cover Google's own infrastructure and the services listed in each report. They do not make your application compliant. You remain responsible for how you configure services, who has access, what your code does, and your own processes.

- Start at the Google Cloud compliance resource center (`cloud.google.com/security/compliance`). It has one page per framework, with the services in scope and any shared responsibility document.
- Check every service in your design against the current in-scope list for that framework. Lists change, and a new service or a Preview feature may not be covered.
- Download Google's audit reports from Compliance Reports Manager and keep them with your own evidence.
- Assured Workloads creates folders with controls for some regulatory regimes, such as location limits and allowed services. It helps to prevent mistakes; it does not certify the workload.

## PCI-DSS (Payment Card Industry Data Security Standard)

**Applies to**: Any system that stores, processes, or transmits cardholder data.

**Key Requirements** (organized by the 12 requirements):
1. **Network security**: Put the cardholder data environment (CDE) in its own project. Segment it with VPC firewall policies that target service accounts or secure tags. No public internet access to CDE resources.
2. **Default credentials**: Change all vendor-supplied defaults. Delete the default VPC network and do not use the default Compute Engine service account. Automate with hardened VM images and container images.
3. **Protect stored data**: Do not rely on default encryption at rest or a Cloud KMS disk key alone. PCI-DSS v4 does not accept disk-level encryption as the only protection for stored card numbers on servers. Use tokenization or encrypt the field itself. Implement data retention and disposal policies.
4. **Encrypt transmission**: TLS 1.2+ for all data in transit. Set an SSL policy on the Application Load Balancer and redirect HTTP to HTTPS.
5. **Anti-malware**: Security Command Center threat detection looks for signs of attack on VMs, containers, and in logs, depending on the service tier. Ask your assessor whether VMs also need an anti-malware agent.
6. **Secure systems**: Patch VMs with VM Manager. Rebuild container images to pick up fixes. IaC security scanning in CI.
7. **Access control**: Least-privilege IAM policies. No shared credentials. Role-based access.
8. **Authentication**: MFA for all non-console access to the CDE, not only for administrators. Access over a network counts as non-console. Enforce 2-Step Verification in Cloud Identity, or in your own identity provider with Workforce Identity Federation. Identity Platform for customer sign-in.
9. **Physical security**: Google is responsible for its data centers. Document this with the PCI-DSS shared responsibility matrix from the compliance resource center.
10. **Logging and monitoring**: Cloud Audit Logs for API activity, with Data Access logs turned on in the CDE. Cloud Logging for application logs. Retain for 1 year minimum, with the latest 3 months ready to search.
11. **Testing**: Quarterly vulnerability scans. Annual penetration testing. IaC scanning in CI.
12. **Security policy**: Document and maintain an information security policy. Review annually.

**Scope reduction**: Use tokenization (via a PCI-compliant payment processor like Stripe) to minimize the CDE footprint. If you never touch raw card numbers, far fewer PCI requirements apply. Confirm the reduced scope with your assessor or payment provider.

## HIPAA (Health Insurance Portability and Accountability Act)

**Applies to**: Organizations handling Protected Health Information (PHI) in the US healthcare context.

**Key Requirements**:
- **BAA (Business Associate Agreement)**: Review and accept Google Cloud's BAA before any PHI is stored or processed. Also sign BAAs with other vendors that handle PHI.
- **Covered products only**: The BAA applies only to the products on Google's HIPAA covered products list. Verify each service on the Google Cloud HIPAA page, and do not use any other product for PHI. Use the organization policy constraint `constraints/gcp.restrictServiceUsage` to limit which services the PHI projects can use.
- **Encryption**: Encrypt PHI in transit (TLS) and at rest. Google Cloud encrypts stored customer content by default; use Cloud KMS keys when you need to control the key. PHI encrypted as described in HHS guidance is not "unsecured PHI", which affects whether a breach must be notified. Confirm with counsel that your setup meets that guidance, including how keys are protected.
- **Access controls**: Role-based access to PHI. Audit access with Cloud Audit Logs. Outside BigQuery, reads of data are recorded only if you turn on Data Access audit logs.
- **Audit trail**: Log all access to, creation of, and modification of PHI. Plan to retain logs for 6 years.
- **Minimum necessary**: Only access and expose the minimum PHI required for the specific purpose.
- **Breach notification**: Notify affected individuals without unreasonable delay, and no later than 60 days after discovering a breach. Report to HHS. Larger breaches also need a media notice, so confirm the thresholds with counsel.

**Architecture considerations**: Isolate PHI in dedicated projects inside a VPC Service Controls perimeter, which limits copying data out through Google Cloud APIs. Use Private Service Connect or Private Google Access to reach Google APIs without public IP addresses. Label the resources that hold PHI for reporting, but never put PHI in resource names, labels, or log messages.

## SOC 2 (Service Organization Control 2)

**Applies to**: Service providers that store or process customer data. Increasingly expected by enterprise customers.

**Type I vs Type II**:
- **Type I**: Point-in-time assessment. "Controls are properly designed as of a specific date." Faster to achieve.
- **Type II**: Assessment over a period (usually 6-12 months). "Controls operated effectively during the review period." More rigorous and more valued.

**Trust Service Criteria**:
1. **Security** (required): Protection against unauthorized access. Covers firewalls, access controls, encryption, monitoring.
2. **Availability**: System is operational and accessible per SLA commitments.
3. **Processing Integrity**: System processing is complete, valid, accurate, and timely.
4. **Confidentiality**: Information designated as confidential is protected.
5. **Privacy**: Personal information is collected, used, retained, and disposed of per the privacy notice.

**Practical implementation**: Google's SOC 2 report covers Google's controls. You need your own audit for yours. Use Compliance Manager in Security Command Center to check resources against a framework continuously, and Audit Manager to collect evidence and produce a report for your auditor. Check that your service tier includes the features you plan to use, and what they cost.

## GDPR (General Data Protection Regulation)

**Applies to**: Any organization processing personal data of EU/EEA residents, regardless of where the organization is located.

**Core Principles**:
- **Lawfulness**: Process data only with a legal basis (consent, contract, legitimate interest, legal obligation).
- **Purpose limitation**: Collect data only for specified, explicit purposes.
- **Data minimization**: Process only the data necessary for the stated purpose.
- **Accuracy**: Keep personal data accurate and up to date.
- **Storage limitation**: Retain data only as long as necessary. Define and enforce retention policies.
- **Integrity and confidentiality**: Protect data with appropriate security measures.

**Data Subject Rights**:
- Right of access (provide a copy of their data)
- Right to rectification (correct inaccurate data)
- Right to erasure ("right to be forgotten")
- Right to data portability (export in machine-readable format)
- Right to object to processing

**Contract**: The Cloud Data Processing Addendum sets out Google's duties when it processes personal data for you. Review it with your data protection lead, together with the list of subprocessors.

**Technical implementation**: Build data subject access request (DSAR) automation. Implement soft-delete with configurable retention. Use Firestore TTL policies, BigQuery table or partition expiration, and Cloud Storage lifecycle rules for automatic data expiry. Remember backups and object versions when you plan erasure. Use Sensitive Data Protection to find personal data you did not know about, and label the data stores for governance.

## Data Residency and Sovereignty

- **Data residency**: Data must be stored within a specific geographic region. Choose Google Cloud locations accordingly (`europe-west1` in Belgium, `australia-southeast1` in Sydney). Check Google's data residency terms for the services they cover.
- **Data sovereignty**: Data is subject to the laws of the country where it is stored.
- Use the organization policy constraint `constraints/gcp.resourceLocations` to restrict resource creation to approved locations, for example the value group `in:eu-locations`.
- The constraint covers only the services on its supported list. It does not affect global resources or resources that already exist, so check those with Cloud Asset Inventory.
- You choose the location when you create a bucket, dataset, or database, and moving it later is a migration. Set it explicitly in Terraform.
- Multi-region locations and cross-region replicas must respect residency requirements; do not replicate to unapproved regions. Include backups and log buckets, which can default to `global`.
- Document data flows across regions for compliance audits.

## Privacy Impact Assessment (PIA)

Conduct a PIA when introducing a new system or significantly changing data processing:

1. **Describe the processing**: What data, from whom, for what purpose, how long retained.
2. **Assess necessity**: Is the processing proportionate to the goal? Could the same outcome be achieved with less data?
3. **Identify risks**: Unauthorized access, accidental disclosure, data loss, function creep.
4. **Define mitigations**: Encryption, access controls, anonymization, pseudonymization, retention limits.
5. **Document and review**: Record the assessment. Review when processing changes or annually.

## Compliance-as-Code Patterns

Automate compliance verification rather than relying on manual audits:

- **Organization Policy**: Prevents a non-compliant resource from being created. Use the built-in constraints (no public IP addresses on VMs, no service account keys, approved locations) and write custom constraints for organization-specific requirements.
- **Compliance Manager** (Security Command Center): Detects drift. It maps cloud controls to built-in frameworks, including PCI-DSS and SOC 2. Check the current framework list for others, such as HIPAA, before you plan around it.
- **Audit Manager**: Runs an assessment of a project, folder, or organization against a framework and collects the evidence in one report. Which frameworks you can audit depends on your Security Command Center tier or Assured Workloads, and some are in Preview. Check its framework list first.
- **Checkov or Trivy**: Check Terraform in CI, before anything is created. Add custom rules for your own controls.
- **Cloud Asset Inventory**: Keeps an inventory and change history of resources and IAM policies, and can send changes to Pub/Sub for your own checks.

A passing scan is evidence for the technical controls it tests. It does not prove compliance with the whole framework.

## Audit Trail Requirements

Across all frameworks, a robust audit trail is a common requirement:

- **Cloud Audit Logs**: Admin Activity logs are always on and kept for 400 days. Data Access logs, which record who read or changed data, are off by default except in BigQuery. Turn them on for the projects that hold regulated data.
- **Central storage**: Create an aggregated sink at the organization, including all child projects, to a log bucket in a separate security project.
- **Application-level audit logs**: Log who did what, when, to which resource. Include the authentication context (user ID, role, IP).
- **Integrity protection**: Set the retention period on the central log bucket, then lock it. A lock cannot be undone, and the logs cannot be deleted early. Put a lien on the project too, so nobody deletes the project and the logs with it. For exported files, use Cloud Storage Bucket Lock.
- **Retention**: PCI-DSS: 1 year. HIPAA: 6 years is the common choice, taken from its documentation rule. SOC2: per policy (typically 1-3 years). GDPR: as long as necessary for the purpose. The `_Default` log bucket keeps logs for only 30 days, so set this explicitly.
- **Access to logs**: Restrict log access to security and compliance roles. Log access to logs (meta-auditing) for sensitive environments.
