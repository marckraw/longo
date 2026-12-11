#!/bin/bash
# Stands in for a coding agent in QA runs. It behaves towards the terminal the
# way Claude Code was recorded behaving: a spinner in the title while it works,
# "✳" while it waits, and a prompt that ends in a line of key hints.
#
#   fake-agent.sh prompt   asks with a prompt on screen, as a permission prompt does
#   fake-agent.sh notify   asks with a notification only
#   fake-agent.sh fail     ends its turn with an error, as a refused request does
#   fake-agent.sh die      is killed in the middle of a turn
#   fake-agent.sh leave    ends its turn with a command still running, and says so
#                          in the record Claude Code keeps of each running copy.
#                          Needs CLAUDE_CONFIG_DIR, to keep that record in.
#
# Each time it waits, one keypress moves it on.

# The app names a program by how it was started, so start again under the name "claude".
if [ -z "$FAKE_AGENT" ]; then
  FAKE_AGENT=1 exec -a claude /bin/bash "$0" "$@"
fi

title() { printf '\033]0;%s\007' "$1"; }

# Waits for a key. Focus reports ("ESC [ I" and "ESC [ O") arrive on the same
# channel and are not keys.
wait_for_key() {
  local key
  while IFS= read -rsn1 key; do
    case "$key" in
      $'\033' | '[' | I | O) ;;
      *) return ;;
    esac
  done
}

work() {
  local seconds=$1 glyphs=('◐' '◑') beat
  for ((beat = 0; beat < seconds * 2; beat++)); do
    title "${glyphs[beat % 2]} Fake task"
    sleep 0.5
  done
}

# Like any full-screen program, do not echo what arrives on the keyboard channel.
stty -echo
trap 'stty echo' EXIT

# Claude Code keeps a record of each running copy, and says in it what it is doing.
if [ "$1" = leave ]; then
  # It writes where CLAUDE_CONFIG_DIR says and nowhere else, so a run can never
  # leave a file among the records of the real Claude Code.
  if [ -z "$CLAUDE_CONFIG_DIR" ]; then
    echo 'fake-agent.sh leave needs CLAUDE_CONFIG_DIR to point at a throwaway folder' >&2
    exit 1
  fi
  records="$CLAUDE_CONFIG_DIR/sessions"
  mkdir -p "$records"
  record() {
    printf '{"pid":%d,"sessionId":"0f0f0f0f-aaaa-4bbb-8ccc-121212121212","kind":"interactive","status":"%s"}\n' \
      $$ "$1" >"$records/$$.json"
  }
  trap 'rm -f "$records/$$.json"; stty echo' EXIT

  record busy
fi

# Ask to be told when the terminal gains or loses focus, as Claude Code does.
printf '\033[?1004h'
echo 'Fake agent is working…'
# Long enough for the app to notice which program is running.
work 5

# The screen at rest: the transcript, then the box to type in between two rules.
rest() {
  local rule
  rule=$(printf '─%.0s' {1..60})
  printf '\n%s\n\n%s\n❯ \n%s\n  fake-agent\n' "$1" "$rule" "$rule"
}

if [ "$1" = leave ]; then
  record shell
  title '✳ Fake task'
  rest '⏺ The tests are running in the background.'
  wait_for_key
  # The command has ended, and the agent takes a turn to report on it.
  record busy
  echo 'The tests passed.'
  work 2
  record idle
  title '✳ Fake task'
  rest '⏺ All 14 tests pass.'
  wait_for_key
  title ''
  exit 0
fi

if [ "$1" = die ]; then
  # No goodbye: the spinner is still in the title when the process is gone.
  kill -9 $$
fi

if [ "$1" = fail ]; then
  title '✳ Fake task'
  rest '∷ API Error: 400 The fake request was made to fail.'
  wait_for_key
  echo 'Trying again…'
  work 2
  title '✳ Fake task'
  rest '⏺ Done this time.'
  wait_for_key
  title ''
  exit 0
fi

title '✳ Fake task'
if [ "$1" = notify ]; then
  printf '\033]9;Fake agent needs your permission\007'
  echo 'Waiting for an answer.'
else
  printf '\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n Esc to cancel · Tab to amend\n'
fi
wait_for_key

echo 'Carrying on…'
work 2

title '✳ Fake task'
printf 'All done.\n\n> \n'
wait_for_key
printf '\033[?1004l'
title ''
