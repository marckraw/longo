#!/bin/bash
# Stands in for Codex in QA runs of session restore. Like Codex, it keeps one
# file for each conversation, which says the folder it was started in and is
# written to as the conversation goes on, and it takes `resume <conversation>`
# to pick one up again.
#
#   fake-codex.sh                 starts a new conversation
#   fake-codex.sh resume <id>     resumes one
#   fake-codex.sh resume          shows its list, as Codex does when given no id
#   fake-codex.sh wait            is in the middle of a turn, waiting on a long tool:
#                                 the line Codex keeps at the foot of a turn stands,
#                                 and nothing else is printed until a key is pressed.
#                                 Then the turn ends, and the next key leaves.
#
# Otherwise it waits for one keypress, then leaves. It takes options after those, and
# says which it was given.

# It writes where CODEX_HOME says and nowhere else, so a run can never leave a
# file among the conversations of the real Codex.
if [ -z "$CODEX_HOME" ]; then
  echo 'fake-codex.sh needs CODEX_HOME to point at a throwaway folder' >&2
  exit 1
fi

# The app names a program by how it was started, so start again as a command named "codex":
# a file in a bin folder that an interpreter runs, as npm installs one.
if [ -z "$FAKE_CODEX" ]; then
  mkdir -p "$CODEX_HOME/bin"
  ln -sf "$0" "$CODEX_HOME/bin/codex"
  FAKE_CODEX=1 exec "$CODEX_HOME/bin/codex" "$@"
fi

if [ "$1" = wait ]; then
  trap 'stty echo' EXIT
  stty -echo
  printf '• I reran the checks. The same issues remained.\n\n'
  printf '• Awaiting scan results (7m 21s • esc to interrupt)'
  IFS= read -rsn1 _
  # The line goes when the turn is over.
  printf '\r\033[K• The scan found nothing new.\n\n› Ask Codex to do anything\n'
  IFS= read -rsn1 _
  exit 0
fi

if [ "$1" = resume ] && [ -n "$2" ]; then
  conversation=$2
  shift 2
  echo "Fake Codex resumed conversation $conversation"
elif [ "$1" = resume ]; then
  conversation=
  echo 'Fake Codex shows its list of conversations'
else
  conversation=$(uuidgen | tr 'A-Z' 'a-z')
  echo "Fake Codex started conversation $conversation"
fi

echo "with options: $*"

if [ -n "$conversation" ]; then
  day="$CODEX_HOME/sessions/$(date +%Y/%m/%d)"
  file=$(find "$CODEX_HOME/sessions" -name "rollout-*-$conversation.jsonl" 2>/dev/null | head -1)
  if [ -z "$file" ]; then
    mkdir -p "$day"
    file="$day/rollout-$(date +%Y-%m-%dT%H-%M-%S)-$conversation.jsonl"
    printf '{"type":"session_meta","payload":{"id":"%s","cwd":"%s","originator":"codex-tui","source":"cli"}}\n' \
      "$conversation" "$PWD" >"$file"
  fi
  # A conversation that goes on is written to.
  printf '{"type":"response_item","payload":{}}\n' >>"$file"
fi

trap 'stty echo' EXIT
stty -echo
IFS= read -rsn1 _
