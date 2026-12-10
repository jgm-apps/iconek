# Security

Conek stores students' names, answers and work, so please report security problems privately.

**To report a problem:** use GitHub's **Security → Report a vulnerability** on this repository (private to the maintainers), with steps to reproduce. Please do not open a public issue for security problems.

What is in place is described in [DEPLOY.md](DEPLOY.md#7-security-checklist): stored and revocable sign-ins, scrypt password hashing, sign-in limits, same-origin checks, a Content Security Policy, a per-connection flood guard, content checks on uploads, and no student data in the repository (`server/data` is never committed).

Keep your server updated: run the latest release, and take nightly backups (`BACKUP_DIR`).
