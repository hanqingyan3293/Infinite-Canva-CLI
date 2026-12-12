# Security

The current supported line is the 0.1.0 release candidate. Updates may change during the candidate period.

## Reporting a vulnerability

If this repository has private vulnerability reporting enabled, use its GitHub Security tab to submit a private report. Otherwise contact the repository owner through a private contact method they have published. Do not put exploitable details, provider credentials, private canvas data or workspace backups in a public issue. No private reporting service or response-time commitment is implied by this file.

A useful report includes the affected version, command/mode, a minimal sanitized reproduction and impact. Supply synthetic fixtures rather than personal documents.

## Data boundaries

Workspace backups contain private configuration and provider keys. Keep backups, CLI contexts, channel files and raw task receipts out of source control. Ordinary channel exports redact secrets; a full workspace backup is intentionally different.

Live mode connects to explicit loopback services and clients. It requires the host bridge and its authorization boundary; do not expose the native service to an untrusted network. Plugins are executable code; install only packages you trust and verify checksums where provided.

Cancellation may stop local polling without cancelling a supplier request. An uncertain submission must be investigated using the original task/request ID rather than blindly resubmitted.
