#!/usr/bin/env bash
set -euo pipefail

API_URL="${API_URL:-http://localhost:3001}"

echo "=== Rate Limit Attack Simulation ==="
echo "Target: $API_URL"
echo ""

# Scenario 1: Simple flood from one IP
echo "--- Scenario 1: Simple flood (same IP, same JA4) ---"
echo "Sending 35 requests to /demo/standard (limit: 30/min)..."
for i in $(seq 1 35); do
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "x-forwarded-for: 203.0.113.42" \
    -H "x-vercel-ja4-digest: t13d_chrome_fp" \
    -H "User-Agent: Mozilla/5.0 Chrome/120" \
    "$API_URL/demo/standard")
  if [ "$status" = "429" ]; then
    echo "  Request $i: $status (BLOCKED - expected after 30)"
  elif [ "$i" -ge 30 ]; then
    echo "  Request $i: $status"
  fi
done
echo ""

# Scenario 2: IP rotation attack (different IPs, same JA4)
echo "--- Scenario 2: IP rotation (different IPs, same JA4) ---"
echo "Sending 205 requests with rotating IPs but same JA4 (limit: 200/min per JA4)..."
for i in $(seq 1 205); do
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "x-forwarded-for: 198.51.100.$((i % 254 + 1))" \
    -H "x-vercel-ja4-digest: t13d_ATTACKER_TOOL" \
    -H "User-Agent: python-requests/2.31" \
    "$API_URL/demo/standard")
  if [ "$status" = "429" ]; then
    echo "  Request $i: $status (BLOCKED by per-JA4 layer - expected after 200)"
    break
  fi
done
echo ""

# Scenario 3: Shared NAT (same IP, different JA4s) - should NOT block
echo "--- Scenario 3: Shared NAT (same IP, different browsers) ---"
echo "Two users behind same IP with different browsers..."
for i in $(seq 1 5); do
  status1=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "x-forwarded-for: 10.0.0.1" \
    -H "x-vercel-ja4-digest: chrome_ja4_fp" \
    -H "User-Agent: Mozilla/5.0 Chrome/120" \
    "$API_URL/demo/standard")
  status2=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "x-forwarded-for: 10.0.0.1" \
    -H "x-vercel-ja4-digest: firefox_ja4_fp" \
    -H "User-Agent: Mozilla/5.0 Firefox/120" \
    "$API_URL/demo/standard")
  echo "  Round $i: Chrome=$status1, Firefox=$status2 (both should be 200)"
done
echo ""

# Scenario 4: Credential stuffing (different IPs, same target email)
echo "--- Scenario 4: Credential stuffing (different IPs, same email) ---"
echo "Sending 12 login attempts with rotating IPs but same email (limit: 10/min)..."
for i in $(seq 1 12); do
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "x-forwarded-for: 198.51.100.$((i % 254 + 1))" \
    -H "x-vercel-ja4-digest: tool_ja4_$i" \
    -H "Content-Type: application/json" \
    -d '{"email":"victim@example.com","password":"guess'$i'"}' \
    -X POST \
    "$API_URL/demo/login")
  if [ "$status" = "429" ]; then
    echo "  Attempt $i: $status (BLOCKED by per-account layer - expected after 10)"
  else
    echo "  Attempt $i: $status"
  fi
done
echo ""

# Scenario 5: Auth brute force (same IP, same JA4)
echo "--- Scenario 5: Auth brute force (strict profile, 5/min) ---"
echo "Sending 7 login attempts from same source..."
for i in $(seq 1 7); do
  status=$(curl -s -o /dev/null -w "%{http_code}" \
    -H "x-forwarded-for: 203.0.113.99" \
    -H "x-vercel-ja4-digest: attacker_ja4" \
    -H "Content-Type: application/json" \
    -d '{"email":"target@example.com","password":"wrong'$i'"}' \
    -X POST \
    "$API_URL/demo/login")
  if [ "$status" = "429" ]; then
    echo "  Attempt $i: $status (BLOCKED by strict session layer - expected after 5)"
  else
    echo "  Attempt $i: $status"
  fi
done
echo ""

echo "=== Simulation complete ==="
