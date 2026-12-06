#!/usr/bin/env bash
# Delete files that were removed from the bundled catalog (data/common) but
# still linger in a synced copy of it. The sync (rsync -u, no --delete) only
# adds and updates files, so a file dropped from the image would otherwise stay
# on the data volume forever.
#
# Usage: prune-removed-data.sh <removed-list> <source-common-dir> <target-common-dir>
#
# <removed-list> holds one path per line, relative to common/ (e.g.
# "procs/Old.js"). Blank lines and lines starting with "#" are ignored. A path
# that still exists in <source-common-dir> is skipped, so re-adding a file to the
# catalog wins over an old entry in the list.
#
# Never fails the caller: problems are reported and the entry is skipped.

LIST="$1"
SOURCE="$2"
TARGET="$3"

if [ -z "${LIST}" ] || [ -z "${SOURCE}" ] || [ -z "${TARGET}" ]; then
  echo "prune-removed-data: usage: $0 <removed-list> <source-common-dir> <target-common-dir>"
  exit 0
fi
if [ ! -f "${LIST}" ]; then
  echo "prune-removed-data: no removal list at '${LIST}', nothing to prune."
  exit 0
fi
if [ ! -d "${TARGET}" ]; then
  echo "prune-removed-data: target '${TARGET}' is not a directory, skipping."
  exit 0
fi

removed=0
while IFS= read -r line || [ -n "${line}" ]; do
  path="${line%$'\r'}"
  case "${path}" in
    ''|'#'*) continue ;;
  esac
  case "/${path}/" in
    *'/../'*|*'/./'*|'//'*)
      echo "prune-removed-data: refusing unsafe path '${path}'"
      continue ;;
  esac
  if [ -e "${SOURCE}/${path}" ] || [ -L "${SOURCE}/${path}" ]; then
    echo "prune-removed-data: '${path}' is still in the bundled data, keeping it (drop it from the list)."
    continue
  fi
  victim="${TARGET}/${path}"
  if [ -d "${victim}" ] && [ ! -L "${victim}" ]; then
    echo "prune-removed-data: '${path}' is a directory, only files are pruned. Skipping."
    continue
  fi
  if [ -e "${victim}" ] || [ -L "${victim}" ]; then
    if rm -f -- "${victim}"; then
      echo "prune-removed-data: removed '${path}'"
      removed=$((removed + 1))
    else
      echo "prune-removed-data: failed to remove '${path}'"
    fi
  fi
done < "${LIST}"

echo "prune-removed-data: ${removed} file(s) removed."
exit 0
