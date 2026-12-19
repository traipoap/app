# syntax=docker/dockerfile:1.7

# ---- builder ----
# Pin linux/amd64 so the image matches the cluster/ECR target no matter
# which machine builds it (e.g. an Apple Silicon Mac).
ARG BUILDPLATFORM=linux/amd64

FROM --platform=$BUILDPLATFORM node:26.15.0-alpine3.24 AS builder

RUN apk update && apk upgrade --no-cache

WORKDIR /app

COPY frontend/package*.json ./
RUN npm ci --omit=dev

COPY frontend/ .
RUN npm run build

# ---- runtime (nginx serve static) -----
FROM --platform=$BUILDPLATFORM nginx:1.31-alpine3.24-slim

# Pull latest security fixes for the base image's packages from the
# current Alpine 3.24 repos (fixes e.g. pcre2 10.49-r0, libexpat 2.8.5-r0
# so Trivy's scan gate passes).
RUN apk update && apk upgrade --no-cache

# Forward nginx access/error logs to stdout/stderr so the container log
# collector (docker logs / ECS awslogs / CloudWatch via Lambda adapter)
# captures them. The base image already ships these symlinks; re-declaring
# them here keeps the intent explicit and survives base-image changes.
RUN ln -sf /dev/stdout /var/log/nginx/access.log && \
    ln -sf /dev/stderr /var/log/nginx/error.log

COPY --from=builder /app/dist /usr/share/nginx/html
# COPY nginx-proxy.conf /etc/nginx/conf.d/default.conf

USER nginx

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
