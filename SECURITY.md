# Handling untrusted files and reporting problems

MoonTexture is a pre-release decoder. Its input checks, per-level limits and tests do not guarantee that arbitrary files are safe. Isolate untrusted processing, bound concurrency and total resource use, and keep a way to terminate a worker. Review the [supported subset](PACKAGE.md#scope) before decoding.

For a sensitive report, use GitHub's private **Report a vulnerability** option if the repository has enabled it. If the option is unavailable, request a private contact method without posting details or a triggering file. This local candidate has no public reporting channel or response-time commitment.

Include the affected revision, target, operating system, observed effect and a minimal, shareable reproduction through a private channel. Keep personal data, credentials and third-party confidential files out of the report.
