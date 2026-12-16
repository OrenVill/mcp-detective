# slices.config.json schema (generic)

```json
{
  "version": 1,
  "recommendedContextTokens": 16000,
  "publicRepoUrl": "https://github.com/org/repo.git",
  "repoMarkers": {
    "paths": ["package.json", "README.md"]
  },
  "waves": {
    "W1": "Short label for ordering group"
  },
  "slices": [
    {
      "id": "R01",
      "title": "Human title",
      "wave": "W1",
      "summary": "One sentence focus",
      "securityLenses": ["..."],
      "edgeCases": ["..."],
      "relatedTests": ["tests/e2e/foo.spec.ts"],
      "include": {
        "paths": ["src/foo.ts", "src/foo.test.ts"],
        "globs": ["src/lib/bar/**/*.ts"],
        "partials": [{ "path": "src/App.tsx", "startLine": 1, "endLine": 400 }]
      }
    }
  ]
}
```

## Fields

| Field | Required | Purpose |
|-------|----------|---------|
| `recommendedContextTokens` | no | Default 16000; used for `manifest.warning` |
| `publicRepoUrl` | no | Used by `--clone` when URL not passed |
| `repoMarkers.paths` | no | All must exist or export aborts (wrong repo root) |
| `waves` | yes | Map id → label; orchestrator order |
| `slices[].include` | yes | At least one of paths / globs / partials |

## Globs

Node 22+ `globSync` from `node:fs`, cwd = `--repo-root`. Exclude `node_modules` by convention.

## Initial prompt composition

1. Slice table (id, wave, summary, lenses, edge cases, related tests)  
2. Full text of `appContextFile` from config or `--app-context`  
3. Instruction to load `bundle.md` / `sources/`