# Next.js 16 Loading Recovery Design

## Goal

Keep Next.js 16 and React 19 while restoring a reproducible install, build, and initial dashboard render.

## Root Cause

`eslint-config-next@16.2.9` requires ESLint 9 or later, while the project declares ESLint 8. After that mismatch is corrected, `lucide-react@0.378.0` blocks React 19 because its peer range ends at React 18. These dependency conflicts make `npm install` and `npm ci` fail before a valid application runtime can be produced. The initial data-load action itself clears `isLoading` on each normal and error path, so it is not the source of the permanent loading screen.

## Design

Update the lint toolchain to ESLint 9 and update Lucide React to a release whose peer range includes React 19, while retaining Next.js 16 / React 19. Regenerate `package-lock.json` from that dependency graph. Replace the removed `next lint` script with ESLint's CLI and add a minimal ESLint flat configuration compatible with the repository's TypeScript and Next.js sources. Retain Next 16's generated TypeScript configuration changes: `jsx: "react-jsx"` and generated route-type includes. Ignore generated dependency, build, and Next environment declaration artifacts.

The verification path is: clean install without legacy peer-dependency bypass, lint, production build, and an HTTP smoke test that confirms the application responds. A browser session must then confirm that the initial loading state transitions to the dashboard.

## Scope

- Update package metadata, lockfile, ESLint configuration, generated Next TypeScript configuration, and ignore rules only.
- Preserve application data-loading and dashboard source code unless verification identifies a separate defect.
- Use a supported Node.js LTS runtime (20 or 22) for the final clean-install verification.
