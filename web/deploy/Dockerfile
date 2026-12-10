FROM node:24-bookworm-slim
WORKDIR /srv/sciflow
COPY --chown=node:node web/ ./web/
COPY --chown=node:node ui/fonts/ ./ui/fonts/
RUN install -d -o node -g node /srv/sciflow/data
ENV NODE_ENV=production SCIFLOW_HOST=0.0.0.0 SCIFLOW_PORT=8787 SCIFLOW_DATA_DIR=/srv/sciflow/data
USER node
EXPOSE 8787
CMD ["node", "web/server.mjs"]
