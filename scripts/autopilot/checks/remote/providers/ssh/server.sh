#!/bin/sh
# The part of a run that stays on the server, in plain POSIX sh: sent beside the archive of the run and `given.sh`, in one folder of the home named for its container.
#   sh .autopilot-run-<container>/server.sh start|look|stop|end
#   `start` removes the runs left behind and starts the container, `look` prints its log once it ended and its state in the last line, `stop` ends it and looks, `end` removes it with the folder.
#   Exits 0 when it did that, 1 with the reason on stderr when it could not, and 2 when it was called any other way. A `start` or an `end` that failed says `none` in its last state when no container is there.

set -u
LC_ALL=C
export LC_ALL

UNTIL=autopilot.until
SECONDS_KEPT=600
ARCHIVE=commit.tar.gz

folder=$(CDPATH= cd "$(dirname "$0")" && pwd -P) || exit 2
home=${folder%/*}
name=${folder##*/.autopilot-run-}

is_run() {
  case $1 in
    *[!A-Za-z0-9-]*) return 1 ;;
    autopilot-?*) return 0 ;;
  esac
  return 1
}

is_number() {
  case $1 in
    '' | *[!0-9]*) return 1 ;;
  esac
}

found() {
  docker ps --all --quiet --filter "name=^/?$1\$"
}

remove() {
  said=$(docker rm --force --volumes "$1" 2>&1) && return 0
  there=$(found "$1") || return 1
  [ -n "$there" ] || return 0
  printf '%s\n' "$said" >&2
  return 1
}

sweep() {
  listed=$(docker ps --all --filter "label=$UNTIL" --format "{{.Names}} {{.Label \"$UNTIL\"}}") || return 1
  now=$(date +%s)
  while read -r other due; do
    is_run "$other" && is_number "$due" && [ "$due" -lt "$now" ] || continue
    remove "$other" && rm -rf "$home/.autopilot-run-$other"
  done <<LISTED
$listed
LISTED
  return 0
}

state() {
  printf '\nautopilot-state %s %s\n' "$name" "$1"
}

start() {
  state none
  umask 077
  chmod 700 "$folder" && chmod 644 "$folder/$ARCHIVE" || return 1
  sweep || return 1
  . "$folder/given.sh" || return 1
  docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image" >/dev/null || return 1
  due=$(($(date +%s) + limit + SECONDS_KEPT))
  state starting
  docker run --detach --init --name "$name" --label "$UNTIL=$due" --cpus "$cpus" --memory "$memory" --log-driver json-file --log-opt mode=blocking --log-opt max-size=1g --log-opt max-file=2 \
    --mount "type=bind,source=$folder/$ARCHIVE,target=/autopilot/$ARCHIVE,readonly" --entrypoint node "$@" >/dev/null || return 1
  state started
}

look() {
  there=$(found "$name") || return 1
  if [ -z "$there" ]; then
    state none
    return
  fi
  seen=$(docker inspect --type container --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}} {{.State.StartedAt}} {{.State.FinishedAt}}' "$name") || return 1
  case $seen in
    exited* | dead*)
      printf '\nautopilot-log %s\n' "$name"
      docker logs "$name" 2>&1
      seen="$seen $?"
      ;;
  esac
  state "$seen"
}

stop() {
  docker stop "$name" >/dev/null || return 1
  look
}

finish() {
  rm -rf "$folder"
  if command -v docker >/dev/null 2>&1; then
    remove "$name" || return 1
  fi
  state none
  [ ! -e "$folder" ]
}

is_run "$name" || exit 2
case ${1-} in
  start | look | stop) "$1" || exit 1 ;;
  end) finish || exit 1 ;;
  *) exit 2 ;;
esac
exit 0
