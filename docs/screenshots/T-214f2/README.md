# T-214f2 — before and after

Built with `NEXT_PUBLIC_LOCALE_PREVIEW=true`, served through `apps/site/e2e/edge-server.ts`, 1,280 px wide.

| Page | Before | After |
|---|---|---|
| Security, English (unchanged) | `security-en.before.png` | `security-en.after.png` |
| Security, German | `security-de.before.png` (404: no route) | `security-de.after.png` |
| Security, French | — (404) | `security-fr.after.png` |
| Security, Japanese | — (404) | `security-ja.after.png` |
| Connectors, the five-step flow | `connectors-steps.before.png` (hand-built list) | `connectors-steps.after.png` (`StepsDiagram`) |
| Partner program, the three steps | `resellers-steps.before.png` (hand-built list) | `resellers-steps.after.png` (`StepsDiagram`) |

Rinse and About keep their lists, by decision (`docs/ui-patterns.md`, "Site four steps").
