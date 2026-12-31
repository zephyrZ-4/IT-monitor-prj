FROM node:24-alpine AS deps
WORKDIR /app
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM node:24-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN apk add --no-cache python3 py3-requests py3-pip py3-lxml && addgroup -S app && adduser -S app -G app
COPY --from=builder --chown=app:app /app/.next/standalone ./
COPY requirements.txt ./
RUN python3 -m venv --system-site-packages /opt/converter && /opt/converter/bin/pip install --no-cache-dir -r requirements.txt
ENV PYTHON_BIN=/opt/converter/bin/python CONVERSION_TASK_ROOT=/tmp/conversion-tasks
RUN mkdir -p /app/upload-cache /app/var/svn-keys && chown app:app /app/upload-cache /app/var/svn-keys && chmod 700 /app/var/svn-keys
ENV LSKY_CACHE_ROOT=/app/upload-cache
USER app
EXPOSE 3000
CMD ["node", "start-web.cjs"]
