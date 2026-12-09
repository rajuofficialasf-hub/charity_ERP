# Seccomp profile of the worker's Chromium

`chromium.json` is Playwright's seccomp profile for Chromium in Docker, taken unchanged (only
reformatted) from `utils/docker/seccomp_profile.json` of microsoft/playwright at the tag v1.64.0:
Docker's default profile with `clone`, `setns` and `unshare` allowed, which Chromium's sandbox needs
to make its user namespace. The worker container runs with
`--security-opt seccomp=infra/seccomp/chromium.json`; without it Chromium finds no usable sandbox
(docs/ops/DEPLOYMENT.md, section 3).

Copyright (c) Microsoft Corporation, licensed under the Apache License, Version 2.0
(https://www.apache.org/licenses/LICENSE-2.0). Replace the file with the one of the new version
when `playwright-core` is upgraded.
