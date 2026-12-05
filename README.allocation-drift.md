# Allocation drift team context

The team is working on [Ghostfolio issue #6840](https://github.com/ghostfolio/ghostfolio/issues/6840). Users choose target weights for individual holdings. X-Ray compares each target with its current portfolio weight and flags drift beyond a configurable threshold.

## Ownership and handoffs

| Owner and branch            | Work                                                                                                                                                                                                                                                                     | What teammates need                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Gio · `feat/drift-settings` | Implement validation, save, clear, and provider key mapping through the [settings endpoint](apps/api/src/app/endpoints/users/user.controller.ts).                                                                                                                        | Follow the [settings contract](ALLOCATION-DRIFT-CONTRACT.md). Test that updating one holding preserves the others.             |
| Max · `feat/drift-rule`     | Match saved targets to the holdings in [PortfolioService.getReport](apps/api/src/app/portfolio/portfolio.service.ts). Use the existing `allocationInPercentage` and register the comparison with the [X-Ray rules service](apps/api/src/app/portfolio/rules.service.ts). | Give Matt the rule key, slider configuration, and a sample report result. Own rule tests and report integration.               |
| Matt · `feat/drift-ui`      | Build the Angular target editor using the existing [HTTP client](libs/ui/src/lib/services/data.service.ts). Display percentages, save fractions, and verify the result in the [X-Ray page](apps/client/src/app/pages/portfolio/x-ray/x-ray-page.component.html).         | Exercise saving, editing, clearing, and refreshing with Gio's API. Verify the threshold control and warning with Max's report. |

Use `feature/allocation-drift` as the shared integration branch. Land the shared settings type there so the rule and editor can use the same contract. The team guide calls for one integrated upstream PR.

## Current implementation

The [allocation drift rule](apps/api/src/models/rules/allocation-drift/allocation-drift.ts) uses the [comparison](apps/api/src/models/rules/allocation-drift/evaluate-allocation-drift.ts) from commit `3a1346abf`. The [engine tests](apps/api/src/models/rules/allocation-drift/allocation-drift.spec.ts) exercise the rule through the X-Ray settings and evaluation services using sample holdings. `PortfolioService.getReport()` reads the saved targets and includes the rule when it can compare them. Browser testing depends on target persistence and the editor.

- Weights and thresholds are fractions. A target of `0.60` means 60%. The initial comparison defaults to `0.05`, or five percentage points.
- A comparable holding outside the threshold fails the check. Equality passes in either direction. Zero is a valid target. The comparison skips missing or non-finite weights and returns `undefined` when no pair can be evaluated.
- The repository resolves rule settings centrally in [rule-settings.ts](apps/api/src/models/rules/rule-settings.ts). Store the configurable threshold in the existing X-Ray settings. Reuse the portfolio snapshot for actual weights so the report and holdings page use the same valuation.

## Settings contract

See the [allocation drift settings contract](ALLOCATION-DRIFT-CONTRACT.md) for the holding identifier, update semantics, and X-Ray behavior.

## Shared acceptance example

Save targets of 60% VTI and 40% BND, refresh, and use a synthetic portfolio with actual weights of 70% and 30%. Both holdings have drifted ten percentage points. X-Ray should fail at a five-point threshold and pass at ten. Clear one target and verify the other survives. Clear both and verify there is no drift warning.

To run the comparison, rules, and report tests from the repository root after installing dependencies:

```sh
node --env-file=.env.example node_modules/jest/bin/jest.js --config apps/api/jest.config.ts --runInBand apps/api/src/models/rules apps/api/src/app/portfolio/portfolio.service.spec.ts
```
