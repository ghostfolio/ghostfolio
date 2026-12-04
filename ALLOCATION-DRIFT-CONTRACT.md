# Allocation drift settings contract

This contract connects Gio’s settings API, Matt’s holdings editor, and Max’s X-Ray report. The report now reads the persisted shape below. Gio can implement the write and read transformations through the existing settings endpoints.

## Types and holding identity

```ts
// Persisted UserSettings
targetAllocations?: Record<string, number>;

// PUT /api/v1/user/setting request
targetAllocations?: Record<string, number | null>;
```

Use `getAssetProfileIdentifier({ dataSource, symbol })` with the canonical server-side data source for storage, for example `YAHOO-VTI`. This distinguishes holdings that share a ticker. Preserve symbol spelling, including any hyphens. When separating the provider from a key, split on the first hyphen.

The editor builds keys using the data source and symbol it receives from the holdings API. The settings API must resolve incoming keys to canonical keys using the existing provider decoding and unmasking conventions, then serialize saved keys back into the same client-facing form used by holdings. For example, an encoded data source in a holding response should also appear encoded in the corresponding client-facing target key. Keep those transformations in the API boundary.

## Updates and validation

| Request entry            | Effect                                                           |
| ------------------------ | ---------------------------------------------------------------- |
| A number from `0` to `1` | Set the target as a fraction. `0.60` means 60%.                  |
| `0`                      | Save an explicit 0% target.                                      |
| `null`                   | Remove that holding’s key. Clearing an absent key has no effect. |
| An omitted key           | Preserve the saved target for that holding.                      |
| An omitted map or `{}`   | Preserve the current targets.                                    |

Apply the patch to the current user’s map, then validate the resulting map before saving it. Accept partial allocations and cap their total at 100%, allowing for floating-point rounding at the boundary. Reject unknown provider identifiers, malformed keys, and non-finite or out-of-range values. Return a validation error without saving any part of an invalid patch. A persisted map contains only numeric targets. Use the existing settings ownership and permissions, including the rule that portfolio settings cannot be edited while impersonating.

For example, starting with `{ "YAHOO-VTI": 0.60, "YAHOO-BND": 0.40 }`, the following request clears VTI and leaves BND saved at 40%. The example uses the unencoded provider names returned by a default self-hosted installation.

```json
{
  "targetAllocations": {
    "YAHOO-VTI": null
  }
}
```

## X-Ray behavior

- The report uses the viewed portfolio’s targets and the existing holding weights. It compares only configured holdings that are still present and skips the drift check when the snapshot reports valuation errors or its allocation denominator is nonpositive.
- Sold holdings can keep their saved targets. They become eligible for comparison when they appear in the portfolio again.
- The report category is `allocationDrift` and the rule key is `AllocationDriftRule`. The threshold lives in `xRayRules.AllocationDriftRule.thresholdMax` and defaults to `0.05`. The slider spans `0` to `0.20` in `0.01` steps. Drift equal to the threshold passes. When there are no comparable holdings, the category is absent and the X-Ray totals are unaffected.

## Handoff checks

- **Gio:** A save survives a reload, updating or clearing one holding preserves other targets and settings, and encoded or masked provider keys round-trip through the settings API. Verify that invalid values and updates from impersonating contexts are rejected.
- **Matt:** Display percentages, send fractional weights, and send `null` when a user clears a field. Verify the 60/40 target and 70/30 actual scenario fails at five points and passes at ten.
- **Max:** The report reads the [shared settings type](libs/common/src/lib/interfaces/user-settings.interface.ts) and the [report tests](apps/api/src/app/portfolio/portfolio.service.spec.ts) exercise it with stored settings fixtures.
