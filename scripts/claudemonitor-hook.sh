#!/bin/sh
# claudemonitor-hook — port is baked in at install time
curl -sf -X POST http://localhost:__PORT__/hook \
  -H "Content-Type: application/json" --data-binary @- || true
