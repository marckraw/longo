# Working on longo.

For any coding agent, and any person, about to change this repository. What the app is
and how it fits together is in [README.md](README.md); the words it uses are in
[GLOSSARY.md](GLOSSARY.md); decisions that are hard to see from the code are in
[docs/ADRs](docs/ADRs).

## Where the work is tracked

Tasks, bugs and ideas are [GitHub issues](https://github.com/marckraw/longo/issues) on
`marckraw/longo`. Nothing is tracked anywhere else.

- Look for an issue before you start. Open one for a bug, a feature or an idea that has
  none; a small fix or a change to the docs needs only its pull request.
- Where there is an issue, name it in the pull request, as `Closes #123`, so merging
  closes it.
- The repository is public and so is everything written in it. Keep secrets, private
  paths and other people's details out of issues, pull requests, commits and screenshots.

```sh
gh issue list --repo marckraw/longo
```

## How a change gets in

1. A feature branch. `main` is protected and takes no direct pushes.
2. `pnpm check` passes: types, lint, format and unit tests.
3. A pull request. CI runs the same check.
4. Merge when the check is green, by rebase.

A change you can see gets a line in [CHANGELOG.md](CHANGELOG.md) under the next
version, written for the person using the app.

Releasing is a separate step and the maintainer's call each time. Do not bump the
version or push a tag unless asked. The steps are in the README, under "Releasing".

## What a change should be

- It solves a problem somebody has, in its smallest useful form. Few features.
- New interface is drawn before it is built, and the build matches the drawing. The
  maintainer draws in puls, a design tool; without access to it, put a sketch in the
  issue.
- Rules live in `src/shared` as plain functions with unit tests. The main process and
  the window call them.
- A change to what the window does gets a test in `e2e`, run against the built app
  with `pnpm qa`. That run rewrites `e2e/screenshots`: commit the ones your change
  altered and restore the rest.
- The name is written "longo.", lowercase, with its dot.
