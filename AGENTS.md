# Repository Guidelines

## Project Structure & Module Organization
This repository is currently minimal and contains only `README.md` at the root. There are no defined source, test, or asset directories yet. If you add code, place it under a dedicated top-level folder (for example, `src/`) and put tests beside it or in `tests/` so the layout stays clear.

## Build, Test, and Development Commands
No build or test commands are configured at this time. If you introduce tooling, document the primary commands here (for example, `make build`, `npm test`, or `./scripts/dev.sh`) along with a one-line description of each.

## Coding Style & Naming Conventions
No style guide or formatter is configured. When adding code:
- Use consistent indentation (e.g., 2 or 4 spaces) within a language.
- Prefer descriptive, lowercase file names like `chat_server.py` or `room_manager.ts`.
- If you add a formatter or linter, note the command (e.g., `npm run lint`) and apply it before committing.

## Testing Guidelines
There are no tests yet. If you add a test framework, define:
- The test location (for example, `tests/` or `src/**/__tests__/`).
- Naming conventions (for example, `*_test.py` or `*.spec.ts`).
- The command to run tests locally.

## Commit & Pull Request Guidelines
Git history contains only a single “Initial commit”, so no commit message convention is established. For now:
- Use short, imperative commit titles (e.g., “Add room model”).
- Include a brief body when changes are non-trivial.
- Pull requests should summarize changes, list testing performed, and link related issues if applicable.

## Security & Configuration Tips
Do not commit secrets or environment files. If configuration is needed, prefer a documented example file (for example, `.env.example`) and describe required variables in the README.
