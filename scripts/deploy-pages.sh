#!/usr/bin/env bash
# NurseSpeak GitHub Pages 배포 스크립트
# 사용법: bash scripts/deploy-pages.sh [owner/repo]
set -euo pipefail
REPO="${1:-k42242835-hue/NurseSpeak}"
cd "$(dirname "$0")/.."

if ! git remote get-url origin >/dev/null 2>&1; then
  git remote add origin "https://github.com/${REPO}.git"
fi
git push -u origin main

# GitHub Pages 활성화 (main 브랜치 root, legacy 빌드) — 이미 켜져 있으면 무시
gh api -X POST "repos/${REPO}/pages" \
  -f "source[branch]=main" -f "source[path]=/" -f "build_type=legacy" >/dev/null 2>&1 || true

gh api "repos/${REPO}/pages" --jq '.html_url + " | status=" + (.status // "")'
