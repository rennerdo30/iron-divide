#!/bin/zsh -l
set -e
cd -- "${0:A:h}"
path+=(/opt/homebrew/bin /usr/local/bin)

if ! command -v node >/dev/null || ! node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22 || major===22 && minor>=13 ? 0:1)" ; then
  print 'Iron Divide needs Node.js 22.13 or newer. Install it from https://nodejs.org/ and open this file again.'
  exit 1
fi
if [[ ! -f dist/server/index.js || ! -f dist/play/index.html || ! -f node_modules/ws/wrapper.mjs ]]; then
  if [[ ! -f src/server/index.ts ]]; then
    print 'The game files are incomplete. Extract the entire Iron Divide folder and open the launcher again.'
    exit 1
  fi
  print 'Preparing Iron Divide for the first time…'
  npm ci
  npm run build
fi
exec node dist/server/index.js --open "$@"
