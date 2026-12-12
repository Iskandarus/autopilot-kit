# The check image of a Node project with no dependency: Node 22, git and the entrypoint of the container contract.
FROM node:22-trixie-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git tini \
  && rm -rf /var/lib/apt/lists/* \
  && git config --system user.name autopilot \
  && git config --system user.email autopilot@localhost \
  && mkdir -p /opt/autopilot

COPY --chmod=644 archive.mjs command.mjs entrypoint.mjs failure.mjs /opt/autopilot/

USER node
WORKDIR /home/node
ENTRYPOINT ["tini", "--", "node", "/opt/autopilot/entrypoint.mjs"]
