# TDC Dental Dashboard (TrueNAS SCALE / Docker). Published as ghcr.io/mullet156/tdc-dental-dashboard.
#
# It runs runner.js, which starts the Dashboard with the settings in /config and,
# once a day, installs newer regular releases from GitHub (checked, with automatic
# rollback). AUTO_UPDATE=off in the YAML stays on the version in the image.
#
#   docker run -d --name tdc-dashboard --network host --restart unless-stopped --user 568:568 \
#     -v /srv/tdc-dashboard:/config ghcr.io/mullet156/tdc-dental-dashboard
#
# /config holds .env (optional), data/ (staff, settings, logins) and certs/.
# See docs/truenas.md.
FROM node:22-alpine
LABEL org.opencontainers.image.source="https://github.com/MULLET156/TDC-Dental-Dashboard" \
      org.opencontainers.image.description="TDC Office Dental Dashboard (built-ins only, self-updating)"
WORKDIR /app
COPY package.json server.js runner.js ./
COPY lib ./lib
COPY public ./public
COPY scripts ./scripts
COPY examples/hello-module ./examples/hello-module
# No AUTO_UPDATE here: unset means on, and Settings → Updates can switch it off (#20).
ENV NODE_ENV=production TDC_CONFIG_DIR=/config TDC_STAGE=live TLS=on OFFICE_CERT=on HOST=0.0.0.0 PORT=3443 \
    DEMO_HELLO=0 UPDATE_HOUR=3
# TrueNAS's "apps" user; it must own the /config dataset.
USER 568:568
EXPOSE 3443
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s CMD node scripts/healthcheck.js
CMD ["node", "runner.js", "/config"]
