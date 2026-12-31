# Security

Please report vulnerabilities privately using the repository's **Security → Report a vulnerability** option rather than a public issue. No versions have been released yet, so fixes land on `main`.

AudioDerg treats project files and imported audio as untrusted. The UI has no filesystem, shell or network permission of its own.

The optional [MCP connection](docs/mcp.md) uses a local Unix socket that exists only while access is on, in a folder only your account can enter. It has no password, so while access is on any program running under your account can connect. Revoke access in Settings or close the project when you are done. Grant editing only when you trust what is running. A grant covers the current project and the live Sound FX workspace.
