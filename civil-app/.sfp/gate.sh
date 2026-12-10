#!/bin/sh
# Candidate consumer recipe: Node 22 / npm locked web application.
# Run after a separate reviewed npm ci. No dependency installation or deploy.
set -eu
test -f package.json
test -f package-lock.json
test -d node_modules
node -e 'if (process.versions.node.split(".")[0] !== "22") process.exit(1)'
npm test
npm run build -- --base=./
test -s dist/index.html
