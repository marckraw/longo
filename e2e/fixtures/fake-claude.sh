#!/bin/bash
# Stands in for Claude Code in QA runs of session restore. Like Claude Code, it
# keeps a file named after its process id that says which conversation it
# holds, and it takes `--resume <conversation>` to pick one up again.
#
#   fake-claude.sh                 starts a new conversation
#   fake-claude.sh --resume <id>   resumes one
#
# It takes options after those, and says which it was given.
#
# It waits for one keypress, then leaves.

# It writes where CLAUDE_CONFIG_DIR says and nowhere else, so a run can never
# leave a file among the records of the real Claude Code.
if [ -z "$CLAUDE_CONFIG_DIR" ]; then
  echo 'fake-claude.sh needs CLAUDE_CONFIG_DIR to point at a throwaway folder' >&2
  exit 1
fi

# The app names a program by how it was started, so start again as a command named "claude":
# a file in a bin folder that an interpreter runs, as npm installs one.
if [ -z "$FAKE_CLAUDE" ]; then
  mkdir -p "$CLAUDE_CONFIG_DIR/bin"
  ln -sf "$0" "$CLAUDE_CONFIG_DIR/bin/claude"
  FAKE_CLAUDE=1 exec "$CLAUDE_CONFIG_DIR/bin/claude" "$@"
fi

title() { printf '\033]0;%s\007' "$1"; }

if [ "$1" = --resume ] && [ -n "$2" ]; then
  conversation=$2
  shift 2
  echo "Fake Claude Code resumed conversation $conversation"
else
  conversation=$(uuidgen | tr 'A-Z' 'a-z')
  echo "Fake Claude Code started conversation $conversation"
fi

echo "with options: $*"

records="$CLAUDE_CONFIG_DIR/sessions"
mkdir -p "$records"
printf '{"pid":%d,"sessionId":"%s","kind":"interactive"}\n' $$ "$conversation" >"$records/$$.json"
trap 'rm -f "$records/$$.json"; title ""; stty echo' EXIT

title '✳ Fake task'
stty -echo
IFS= read -rsn1 _
