# Build from the repository root:
#   docker build -f apps/queerglobal/Dockerfile -t queerglobal-hub .
FROM golang:1.27.5-alpine3.25 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/queerglobal ./apps/queerglobal

FROM alpine:3.25
RUN apk add --no-cache ca-certificates curl \
 && adduser -D -H -u 10001 hub \
 && mkdir -p /data && chown hub /data
WORKDIR /app
COPY --from=build /out/queerglobal /app/queerglobal
# hubconfig/schemas points at ../../../../aggregates/resource, so keep the
# repository layout for both directories.
COPY apps/queerglobal/hubconfig /app/apps/queerglobal/hubconfig
COPY aggregates/resource /app/aggregates/resource
ENV PORT=8080 \
    DB_PATH=/data/queerglobal.db \
    HUB_CONFIG_DIR=/app/apps/queerglobal/hubconfig
USER hub
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --retries=10 CMD curl -fsS http://localhost:${PORT}/health || exit 1
CMD ["/app/queerglobal"]
