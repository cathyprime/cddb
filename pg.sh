#!/usr/bin/env bash
# Run a Postgres container configured from .env in the foreground.
# Ctrl+C stops it; --rm deletes the container (and its data) on exit.
set -euo pipefail

cd "$(dirname "$0")"
set -a
. ./.env
set +a

exec docker run --rm \
    --name cddb-pg \
    -e POSTGRES_USER="$POSTGRES_USER" \
    -e POSTGRES_PASSWORD="$POSTGRES_PASSWORD" \
    -e POSTGRES_DB="$POSTGRES_DB" \
    -p "$POSTGRES_ADDRESS:$POSTGRES_PORT:5432" \
    postgres:17
