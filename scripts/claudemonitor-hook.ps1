# claudemonitor-hook — port is baked in at install time
$body = $input | Out-String
try {
  Invoke-RestMethod -Uri "http://localhost:__PORT__/hook" `
    -Method POST -Body $body -ContentType "application/json"
} catch {}
