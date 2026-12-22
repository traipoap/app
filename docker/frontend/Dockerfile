ARG BUILDPLATFORM=linux/amd64

FROM --platform=$BUILDPLATFORM node:26.15.1-alpine3.24 AS builder

RUN apk update && apk upgrade --no-cache

WORKDIR /app

COPY frontend/package*.json ./
RUN npm ci --omit=dev

COPY frontend/ .
RUN npm run build

FROM --platform=$BUILDPLATFORM nginx:1.31-alpine3.24-slim

RUN apk update && apk upgrade --no-cache

# Forward nginx access/error logs to stdout/stderr so the container log
# collector (docker logs / ECS awslogs / CloudWatch via Lambda adapter)
# captures them. The base image already ships these symlinks; re-declaring
# them here keeps the intent explicit and survives base-image changes.
RUN ln -sf /dev/stdout /var/log/nginx/access.log && \
    ln -sf /dev/stderr /var/log/nginx/error.log

COPY --from=builder /app/dist /usr/share/nginx/html
COPY docker/frontend/nginx-proxy.conf /etc/nginx/conf.d/default.conf

USER nginx

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
