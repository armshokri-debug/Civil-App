#!/usr/bin/env bash
# Import licensed reference imagery once, never hotlink photos at runtime.
set -euo pipefail
cd "$(dirname "$0")/.."
dest=public/assets
mkdir -p "$dest"
import_photo() {
  local name="$1" source="$2" temp
  [[ -s "$dest/$name.webp" ]] && return
  temp="$(mktemp "$dest/$name.XXXXXX")"
  if ! curl --silent --show-error --fail --location --retry 2 --max-time 60 --proto '=https' --proto-redir '=https' "$source?fit=max&fm=webp&q=89&w=1800" -o "$temp"; then
    rm -f "$temp"
    echo "Could not import licensed asset $name" >&2
    return 1
  fi
  node --input-type=module - "$temp" <<'NODE'
import fs from 'node:fs';
const b=fs.readFileSync(process.argv[2]);
if(b.length<12000||b.length>1500000||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WEBP')throw Error('Invalid WebP asset');
NODE
  mv "$temp" "$dest/$name.webp"
  sha256sum "$dest/$name.webp"
}
import_photo gallery-villa https://images.unsplash.com/photo-1760067537293-6b30141d6a52
import_photo gallery-residence https://images.unsplash.com/photo-1769780265587-037ee842c0b0
import_photo gallery-courtyard https://images.unsplash.com/photo-1773338359940-800463bdb926
