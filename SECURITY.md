# Security

Please report vulnerabilities privately using the repository's **Security → Report a vulnerability** option rather than a public issue. No versions have been released yet, so fixes land on `main`.

AudioDerg treats project files and imported audio as untrusted. The UI has no filesystem, shell or network permission of its own.

The optional [MCP connection](docs/mcp.md) uses a temporary local Unix socket and a per-grant token. Never include the generated client configuration in a bug report. Revoke access in Settings or close the project if you suspect disclosure. Grant editing only to a trusted client. A grant covers the current project and the live Sound FX workspace.
