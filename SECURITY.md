# Security Policy

Sextante handles authentication, OAuth tokens and personal financial data, so
security reports are genuinely welcome.

## Supported versions

Sextante is a continuously deployed web service, not a versioned package. Only
the current `main` branch, which is what runs at https://sextante.fpardo.net, is
supported and receives security fixes. Self-hosted copies should track `main`;
older commits and forks are not patched.

## Reporting a vulnerability

**Please report security problems privately, never in public.**

Email **sextante_support.reunite445@passmail.net** with the details and, if you
can, steps to reproduce.

This is a single-maintainer side project, so these are targets, not contractual
guarantees:

| Step | Target |
|---|---|
| Acknowledge the report | 3 working days |
| Initial assessment (confirmed or not, severity) | 7 days |
| Fix deployed: critical or high (user data exposure, account takeover) | 7 days |
| Fix deployed: medium | 30 days |
| Fix deployed: low | Next routine maintenance, within 90 days |

I'll keep you updated while the fix is in progress. Please give me a reasonable
chance to fix the issue before disclosing it publicly; once it is deployed I'm
happy to credit you in the changelog if you want.

Good-faith research is welcome: test only against your own account, don't
access or modify other users' data, don't degrade the service (no load or
denial-of-service testing) and don't use social engineering. I won't pursue
legal action for research done within these limits.

## Scope

In scope:

- Authentication and session handling (`apps/api/src/auth/`)
- The OAuth 2.1 authorization server and the MCP endpoint (`apps/api/src/oauth/`,
  `apps/api/src/mcp/`) — in particular anything that lets one user reach another
  user's positions
- Data access in the API (`apps/api/src/positions/`, `portfolio/`, `account/`)
- Security headers and CSP (`next.config.ts`)
- The deployment and backup tooling (`docker-compose.prod.yml`, `scripts/backup/`)

Out of scope:

- The **accuracy of financial or tax calculations**. Those are documented as
  approximations and explicitly not advice. Bugs there are ordinary reports —
  email them, ideally with the expected figure and a source.
- Anything requiring physical or already-privileged access to the host.
- Missing hardening on the demo/dev Compose stack (`docker-compose.yml`), which
  ships intentionally weak defaults for local development.

## Known design decisions

These are deliberate, documented trade-offs rather than oversights:

- **`script-src` uses `'unsafe-inline'`** instead of a nonce. A nonce-based CSP
  would force per-request rendering and kill static generation / ISR for the
  calculators and the wiki. Reasoning is in `next.config.ts`.
- **The MCP write tools return a tool-level error rather than HTTP 403** when a
  read-only token calls them. All MCP tools share one endpoint, so the scope
  check has to be per-tool; the error prompts the client to reconnect with write
  permission.
