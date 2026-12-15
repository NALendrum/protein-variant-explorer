#!/usr/bin/env bash
# Runs every command listed in .agents/checks (or the file given as $1).
# Stops at the first failure. Exit 0 only if every check passed.
set -u

file="${1:-.agents/checks}"

if [ ! -f "$file" ]; then
  echo "VERIFY FAILED: $file not found. Run the setup-workflow skill first."
  exit 1
fi

count=0
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in
    '' | '#'*) continue ;;
  esac
  count=$((count + 1))
  echo "==> $line"
  if ! bash -c "$line" </dev/null; then
    echo "VERIFY FAILED: $line"
    exit 1
  fi
done <"$file"

if [ "$count" -eq 0 ]; then
  echo "VERIFY FAILED: $file lists no checks."
  exit 1
fi

echo "VERIFY PASSED ($count checks)"
