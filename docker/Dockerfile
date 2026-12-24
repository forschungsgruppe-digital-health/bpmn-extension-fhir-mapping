# syntax=docker/dockerfile:1
#
# Local preview of the tree that GitHub Pages serves for one branch:
# documentation site, API reference and demo. A preview, not a deployment —
# the published site is built and deployed by .github/workflows/pages.yml and
# docs-preview.yml only.
#
#   docker compose up --build --detach --wait     (npm run preview:docker)
#   docker compose down                           (npm run preview:docker:down)
#
# The build stage runs tools/build-site-tree.sh, the one recipe the two Pages
# workflows use per tree, with the base path of the release site. The runtime
# stage is an unprivileged nginx with the static files; it has no Node.js.
#
# The build context is the repository root (see ../compose.yaml and
# ../.dockerignore). It has no git directory, which shows in two places: the
# pages carry no "Last updated" date, and the version matrix can be generated
# only as long as docs-site/published-versions.json lists no release (its rows
# are read from the release tags).

# Path the tree is served from, exactly as on GitHub Pages. The same value is
# the default of SITE_BASE in tools/assemble-pages-site.sh and of DEFAULT_BASE
# in docs-site/astro.config.mjs.
ARG SITE_BASE=/bpmn-extension-fhir-mapping

# Node.js 22: the oldest major of `engines.node`. The Pages workflows build with
# the one in `.nvmrc`.
FROM node:22-bookworm-slim AS build
ARG SITE_BASE

ENV CI=true \
    ASTRO_TELEMETRY_DISABLED=1 \
    npm_config_audit=false \
    npm_config_fund=false \
    npm_config_update_notifier=false

RUN install -d -o node -g node /workspace /site /nginx
USER node
WORKDIR /workspace

# Manifests first, so that a change to the sources does not reinstall the
# dependencies. `npm ci` runs the root `prepare` script, hence setup-hooks.mjs.
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node extension/package.json extension/
COPY --chown=node:node extension/lint/bpmnlint-plugin-fhir-mapping/package.json extension/lint/bpmnlint-plugin-fhir-mapping/
COPY --chown=node:node demo/package.json demo/
COPY --chown=node:node tools/setup-hooks.mjs tools/
COPY --chown=node:node docs-site/package.json docs-site/package-lock.json docs-site/

# The two installs of tools/build-site-tree.sh, which is run with
# --skip-install below.
RUN --mount=type=cache,target=/home/node/.npm,uid=1000,gid=1000 \
    npm ci --legacy-peer-deps \
 && npm ci --prefix docs-site

COPY --chown=node:node . .

# Type gate, API coverage gate, generated pages, site build, demo build,
# assembly and link check — the same steps, in the same order, as in CI.
RUN bash tools/build-site-tree.sh . "$SITE_BASE" /site --skip-install

RUN sed "s#@SITE_BASE@#${SITE_BASE}#g" docker/nginx.conf.template > /nginx/default.conf


FROM nginxinc/nginx-unprivileged:1.30-alpine AS runtime
ARG SITE_BASE

COPY --from=build /nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /site /srv/preview${SITE_BASE}

EXPOSE 8080

# `/` redirects to the base path, so this request ends on the start page of
# the documentation.
HEALTHCHECK --interval=5s --timeout=3s --start-period=2s --retries=6 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
