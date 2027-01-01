# The image athanor runs grimoire's checks in. Its build context is this folder
# alone. From npm it takes Claude Code's binary, fetched and unpacked with no
# install, and the locked folders below, installed with no install script run.
#
# node:26-trixie-slim, pinned by digest so a moved tag cannot change what runs
# the checks without a reviewed change. CI runs Node 26; Node 24 stays the floor (the `node24` job),
# and trixie has Python 3.13 where SkillSpector needs 3.12 or later. The
# digest is the multi-platform index; to move it, pull the tag, read its new
# digest from `docker buildx imagetools inspect`, and review the diff here.
FROM node:26-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389

# git, because athanor's boot script commits the snapshot only when the image has
# it, and the tests and rule 2b of scripts/check.mjs need a repository.
# ca-certificates lets git fetch over https, and python3-venv runs SkillSpector.
# chromium, at /usr/bin/chromium where the tests look for a Chrome, so the tests that
# drive a real browser run here as in CI and do not skip (GRIM-334); each starts it
# headless with --no-sandbox, as a container's user needs.
# Each package is pinned to the version trixie's archive had when the base image's
# digest was last moved (GRIM-340), so a rebuild cannot swap in a new Chromium with
# no change here; hadolint's DL3008 in .github/workflows/check.yml fails a
# package left unpinned. Debian's archive keeps only a version or two per package:
# when it drops a pinned one, this build fails at `apt-get install` with "Version
# ... was not found". The fix is to bump the pin: run `apt-cache policy <package>`
# in the base image after `apt-get update`, set its Candidate here, and review the
# diff. Bump the pins when Dependabot moves the digest above, too.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      git=1:2.47.3-0+deb13u1 \
      ca-certificates=20250419+deb13u1 \
      python3-venv=3.13.5-1 \
      chromium=156.0.8078.159-1~deb13u1 \
 && rm -rf /var/lib/apt/lists/*

# Claude Code, for the `validate`, `plugin-test` and `typecheck` commands: the same pinned
# platform package .github/workflows/check.yml fetches, fetched the
# same way, with `npm pack` and `tar` and no install, so no package script runs.
# The pins move together; docs/security/scanners.md says how to bump them. The
# fetch is at build time, so a run does not fetch it. The mod's
# case that builds a junction does not run here, as on any host but Windows
# (#481). The folder goes last on PATH, so nothing in the package can stand in for the
# image's own sh, node or git.
#
# The tarball is held to its sha512 before it is unpacked: the registry's
# published `integrity` for this version, in hex, read with
# `npm view @anthropic-ai/claude-code-linux-x64@<version> dist.integrity`. This
# image runs on the owner's machine, which the CI jobs' version-only pin does
# not reach (#477). A bump changes the hash with the version.
RUN mkdir -p /opt/claude \
 && cd /opt/claude \
 && npm pack --ignore-scripts @anthropic-ai/claude-code-linux-x64@2.1.332 \
 && echo "7f8256873c18bad2481d2702eff75838f5fab36f2db7b6400e1b0e8bccf0387ab97c53c4b94782861d8d31f8a74a0d06ad472463169e79b0b88740ea88accb73  anthropic-ai-claude-code-linux-x64-2.1.332.tgz" | sha512sum -c - \
 && tar -xzf anthropic-ai-claude-code-linux-x64-2.1.332.tgz \
 && rm anthropic-ai-claude-code-linux-x64-2.1.332.tgz \
 && npm cache clean --force
ENV PATH="$PATH:/opt/claude/package" \
    DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1

# Pinned runtime packages for the Brigade service (@modelcontextprotocol/sdk,
# @modelcontextprotocol/ext-apps, ws), installed with --ignore-scripts and
# --omit=optional so athanor's runs load them with no install of their own.
COPY deps-package.json /tmp/grimoire-deps/package.json
COPY deps-package-lock.json /tmp/grimoire-deps/package-lock.json
RUN mkdir -p /opt/grimoire-deps \
 && npm ci --ignore-scripts --omit=optional --no-audit --no-fund --prefix /tmp/grimoire-deps \
 && mv /tmp/grimoire-deps/node_modules /opt/grimoire-deps/node_modules \
 && rm -rf /tmp/grimoire-deps \
 && npm cache clean --force
ENV GRIMOIRE_DEPS_DIR=/opt/grimoire-deps
# The test-hygiene lint (GRIM-554): Oxlint and the package that holds ESLint's own
# rules for it, pinned in lint/, installed the same way, with no install script
# run, but without --omit=optional: Oxlint's program for each system is an optional
# package, and npm installs only the one for this image. So tests/test-hygiene.test.mts can lint the tests with no install of its own.
# .github/workflows/check.yml installs the same lock.
COPY lint/deps-package.json /tmp/grimoire-lint/package.json
COPY lint/deps-package-lock.json /tmp/grimoire-lint/package-lock.json
RUN mkdir -p /opt/grimoire-lint \
 && npm ci --ignore-scripts --no-audit --no-fund --prefix /tmp/grimoire-lint \
 && mv /tmp/grimoire-lint/node_modules /opt/grimoire-lint/node_modules \
 && rm -rf /tmp/grimoire-lint \
 && npm cache clean --force
ENV GRIMOIRE_LINT_DIR=/opt/grimoire-lint
# The random orders of events (GRIM-762): fast-check, pinned in orders/ and installed the same way, for
# tests/brigade-orders.test.mts. .github/workflows/check.yml installs the same lock.
COPY orders/deps-package.json /tmp/grimoire-orders/package.json
COPY orders/deps-package-lock.json /tmp/grimoire-orders/package-lock.json
RUN mkdir -p /opt/grimoire-orders \
 && npm ci --ignore-scripts --no-audit --no-fund --prefix /tmp/grimoire-orders \
 && mv /tmp/grimoire-orders/node_modules /opt/grimoire-orders/node_modules \
 && rm -rf /tmp/grimoire-orders \
 && npm cache clean --force
ENV GRIMOIRE_ORDERS_DIR=/opt/grimoire-orders
# The page without a screen (GRIM-876): jsdom, pinned in page/ and installed the same way, for
# tests/page-in-process.mts. .github/workflows/check.yml installs the same lock.
COPY page/deps-package.json /tmp/grimoire-page/package.json
COPY page/deps-package-lock.json /tmp/grimoire-page/package-lock.json
RUN mkdir -p /opt/grimoire-page \
 && npm ci --ignore-scripts --no-audit --no-fund --prefix /tmp/grimoire-page \
 && mv /tmp/grimoire-page/node_modules /opt/grimoire-page/node_modules \
 && rm -rf /tmp/grimoire-page \
 && npm cache clean --force
ENV GRIMOIRE_PAGE_DIR=/opt/grimoire-page
# The type check (GRIM-740): TypeScript's native compiler and Node's types, pinned in typecheck/ and installed the
# same way, for the `typecheck` command. .github/workflows/check.yml installs the same lock.
COPY typecheck/deps-package.json /tmp/grimoire-typecheck/package.json
COPY typecheck/deps-package-lock.json /tmp/grimoire-typecheck/package-lock.json
RUN mkdir -p /opt/grimoire-typecheck \
 && npm ci --ignore-scripts --no-audit --no-fund --prefix /tmp/grimoire-typecheck \
 && mv /tmp/grimoire-typecheck/node_modules /opt/grimoire-typecheck/node_modules \
 && rm -rf /tmp/grimoire-typecheck \
 && npm cache clean --force

# SkillSpector, for the `scan` command: the commit skillspector.pin names, which
# .github/workflows/skillspector.yml installs too, with its dependencies from
# skillspector-deps.txt, as wheels held to their sha256. docs/security/scanners.md
# says how to bump both.
#
# The install runs as a user of its own, which owns only /opt/skillspector, so
# nothing it installs can change node, git, claude or the home of the user the
# checks run as.
#
# The two RUN steps stay apart on purpose: an installed package can run code
# whenever Python starts, so the first step only downloads, and nothing is
# installed until the second, which has no network. Never join them. The second
# replaces its shell with one that never had the proxy settings Docker may pass,
# which can hold a password: after a plain `unset`, a package could still read them
# from /proc.
#
# One link puts `skillspector` on PATH, and not the folder, so no package can put
# a program of its own there.
COPY skillspector.pin skillspector-deps.txt /opt/
RUN useradd --system --no-create-home scanner && install -d -o scanner /opt/skillspector \
 && ln -s /opt/skillspector/bin/skillspector /usr/local/bin/skillspector
USER scanner
RUN python3 -m venv /opt/skillspector \
 && /opt/skillspector/bin/pip download --no-cache-dir --only-binary :all: --require-hashes -r /opt/skillspector-deps.txt -d /opt/skillspector/wheels \
 && pin="$(cat /opt/skillspector.pin)" && url="${pin#git+}" \
 && git init -q /opt/skillspector/source \
 && git -C /opt/skillspector/source fetch -q --depth 1 "${url%@*}" "${pin##*@}" \
 && git -C /opt/skillspector/source checkout -q FETCH_HEAD
RUN --network=none exec env -u HTTP_PROXY -u http_proxy -u HTTPS_PROXY -u https_proxy -u FTP_PROXY -u ftp_proxy -u NO_PROXY -u no_proxy -u ALL_PROXY -u all_proxy sh -c '\
    /opt/skillspector/bin/pip install --no-cache-dir --no-index --find-links /opt/skillspector/wheels --require-hashes -r /opt/skillspector-deps.txt \
 && /opt/skillspector/bin/pip install --no-cache-dir --no-index --no-deps --no-build-isolation /opt/skillspector/source \
 && rm -rf /opt/skillspector/wheels /opt/skillspector/source \
 && /opt/skillspector/bin/skillspector --help > /dev/null'

# The image's own non-root user. athanor copies the snapshot into $HOME/work and
# runs the commands there, so the user must own its home.
USER node
