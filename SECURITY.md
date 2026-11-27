# Security policy

Clearwise runs with access to your files and, when you approve a prompt, administrator rights. Security issues are taken seriously.

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Use GitHub's private reporting instead: **Security → Report a vulnerability** on this repository.

Include:
- what an attacker could do,
- the steps or input needed to reproduce it,
- your Windows and Clearwise versions.

You can expect an acknowledgement within a few days and a fix or mitigation plan once the issue is confirmed.

## Supported versions

| Version | Supported |
|---|---|
| 1.x | Yes |

## How Clearwise limits risk

- The renderer is sandboxed (context isolation, no Node integration, strict Content-Security-Policy) and reaches the system only through a narrow, validated IPC API.
- Destructive actions take item IDs from the last scan, never arbitrary paths.
- Every delete passes `assertDeletable`, which refuses drive roots, personal folders themselves, Program Files (except Steam cache folders), `.git` and most of `C:\Windows`.
- Links and junctions are removed without following them.
- PowerShell inputs are passed as base64-encoded JSON, never interpolated into script text.
- Administrator steps run through one UAC prompt per action; the app itself does not run elevated.
- External links open only fixed, official driver pages.
- No telemetry, accounts or servers.
