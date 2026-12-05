export interface AllocationWeights {
  actualWeight?: number;
  targetWeight?: number;
}

// Weights and the threshold are fractions. An undefined result means there
// were no comparable holdings.
export function evaluateAllocationDrift(
  allocations: readonly AllocationWeights[],
  thresholdMax = 0.05
): boolean | undefined {
  let hasComparableHolding = false;

  for (const { actualWeight, targetWeight } of allocations) {
    if (
      actualWeight === undefined ||
      targetWeight === undefined ||
      !Number.isFinite(actualWeight) ||
      !Number.isFinite(targetWeight)
    ) {
      continue;
    }

    hasComparableHolding = true;
    const drift = Math.abs(actualWeight - targetWeight);

    // Subtracting fractional weights can place an exact boundary just above it.
    const tolerance = thresholdMax === 0 ? 0 : Number.EPSILON;
    if (drift - thresholdMax > tolerance) {
      return false;
    }
  }

  return hasComparableHolding ? true : undefined;
}
