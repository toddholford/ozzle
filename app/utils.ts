// app/utils.ts
import { Debt, SimulationNode, Strategy, PriorityType, SafestSubStrategy } from './types';

const DANGEROUS_APR = 25;

// Helper to calculate months to pay off a single debt
export function calculateMonths(balance: number, payment: number): number {
  if (payment <= 0) return Infinity;
  return Math.ceil(balance / payment);
}

// Estimate total interest cost if a debt is left unpaid for a long time
// Uses simple interest: balance * (apr/100) * (balance / minPayment) months / 12
function estimateInterestCost(debt: Debt): number {
  if (debt.apr <= 0 || debt.minPayment <= 0) return 0;
  const monthsToPayAtMin = debt.balance / debt.minPayment;
  return debt.balance * (debt.apr / 100) * (monthsToPayAtMin / 12);
}

export function calculateNextOptions(
  currentDebts: Debt[],
  currentSnowball: number,
  totalElapsed: number,
  parentId: string
): SimulationNode[] {
  return currentDebts.map((targetDebt) => {
    const effectivePayment = targetDebt.minPayment + currentSnowball;
    const monthsToPay = calculateMonths(targetDebt.balance, effectivePayment);

    const extraDebtsPayedOff: { name: string; minPayment: number }[] = [];
    let extraSnowball = 0;

    const nextDebts: Debt[] = currentDebts
      .filter((d) => d.id !== targetDebt.id)
      .map((otherDebt) => {
        const paidAmount = otherDebt.minPayment * monthsToPay;
        const newBalance = Math.max(0, otherDebt.balance - paidAmount);
        return { ...otherDebt, balance: newBalance };
      })
      .filter((otherDebt) => {
        if (otherDebt.balance === 0) {
          extraDebtsPayedOff.push({ name: otherDebt.name, minPayment: otherDebt.minPayment });
          extraSnowball += otherDebt.minPayment;
          return false;
        }
        return true;
      });

    const nextSnowball = currentSnowball + targetDebt.minPayment + extraSnowball;

    return {
      id: `${parentId}-${targetDebt.id}`,
      parentId: parentId,
      debtPaid: targetDebt.name,
      monthsTaken: monthsToPay,
      totalMonthsElapsed: totalElapsed + monthsToPay,
      currentSnowball: nextSnowball,
      remainingDebts: nextDebts,
      extraDebtsPayedOff,
      debtMinPayment: targetDebt.minPayment,
      snowballBefore: currentSnowball,
    };
  });
}

// -- OPTIMAL PATH FINDING --

function simulatePath(
  debts: Debt[],
  currentSnowball: number,
  elapsed: number,
  path: string[],
  strategy: Strategy,
  priority: PriorityType,
  safestSub: SafestSubStrategy = 'SMALLEST_FIRST'
): { path: string[], totalTime: number } {
  if (debts.length === 0) {
    return { path, totalTime: elapsed };
  }

  let candidates = debts;

  // --- PRIORITY FILTER (applies on top of any strategy) ---
  if (priority !== 'NONE') {
    let priorityDebts: Debt[] = [];
    switch (priority) {
      case 'HIGH_APR':
        priorityDebts = debts.filter(d => d.apr >= 15);
        break;
      case 'CREDIT_CARD':
        priorityDebts = debts.filter(d => d.type === 'Credit Card');
        break;
      case 'PERSONAL_LOAN':
        priorityDebts = debts.filter(d => d.type === 'Personal Loan');
        break;
      case 'STUDENT_LOAN':
        priorityDebts = debts.filter(d => d.type === 'Student Loan');
        break;
      case 'MEDICAL_BILL':
        priorityDebts = debts.filter(d => d.type === 'Medical Bill');
        break;
    }
    if (priorityDebts.length > 0) {
      candidates = priorityDebts;
    }
  }

  // --- STRATEGY LOGIC ---
  if (strategy === 'QUICKEST') {
    // Brute-force: try every candidate, recurse, keep the path with least total months.
    // No pre-filtering — we check ALL debts to find the true optimum.
    let bestResult: { path: string[], totalTime: number } = { path: [], totalTime: Infinity };

    for (const target of candidates) {
      const effectivePayment = target.minPayment + currentSnowball;
      const monthsToPay = calculateMonths(target.balance, effectivePayment);

      let extraSnowball = 0;
      const nextDebts = debts
        .filter(d => d.id !== target.id)
        .map(d => ({ ...d, balance: Math.max(0, d.balance - d.minPayment * monthsToPay) }))
        .filter(d => {
          if (d.balance === 0) { extraSnowball += d.minPayment; return false; }
          return true;
        });

      const result = simulatePath(
        nextDebts,
        currentSnowball + target.minPayment + extraSnowball,
        elapsed + monthsToPay,
        [...path, target.id],
        strategy, priority, safestSub
      );

      if (result.totalTime < bestResult.totalTime) {
        bestResult = result;
      }
    }
    return bestResult;

  } else if (strategy === 'SAFEST') {
    // Step 1: isolate debts with APR >= DANGEROUS_APR
    const highApr = candidates.filter(d => d.apr >= DANGEROUS_APR);
    // If there are high-APR debts, we MUST pick from those first.
    // Otherwise fall back to all candidates.
    const pool = highApr.length > 0 ? highApr : candidates;

    // Step 2: pick ONE target from the pool according to the sub-strategy
    let target: Debt;
    switch (safestSub) {
      case 'SMALLEST_FIRST':
        target = [...pool].sort((a, b) => a.balance - b.balance)[0];
        break;
      case 'HIGHEST_APR_FIRST':
        target = [...pool].sort((a, b) => b.apr - a.apr)[0];
        break;
      case 'MOST_COSTLY_FIRST':
      default:
        target = [...pool].sort((a, b) => estimateInterestCost(b) - estimateInterestCost(a))[0];
        break;
    }

    const effectivePayment = target.minPayment + currentSnowball;
    const monthsToPay = calculateMonths(target.balance, effectivePayment);

    let extraSnowball = 0;
    const nextDebts = debts
      .filter(d => d.id !== target.id)
      .map(d => ({ ...d, balance: Math.max(0, d.balance - d.minPayment * monthsToPay) }))
      .filter(d => {
        if (d.balance === 0) { extraSnowball += d.minPayment; return false; }
        return true;
      });

    return simulatePath(
      nextDebts,
      currentSnowball + target.minPayment + extraSnowball,
      elapsed + monthsToPay,
      [...path, target.id],
      strategy, priority, safestSub
    );

  } else if (strategy === 'HEAVY_HITTER') {
    // Greedy: always pick the debt with the highest minPayment first.
    const target = [...candidates].sort((a, b) => b.minPayment - a.minPayment)[0];

    const effectivePayment = target.minPayment + currentSnowball;
    const monthsToPay = calculateMonths(target.balance, effectivePayment);

    let extraSnowball = 0;
    const nextDebts = debts
      .filter(d => d.id !== target.id)
      .map(d => ({ ...d, balance: Math.max(0, d.balance - d.minPayment * monthsToPay) }))
      .filter(d => {
        if (d.balance === 0) { extraSnowball += d.minPayment; return false; }
        return true;
      });

    return simulatePath(
      nextDebts,
      currentSnowball + target.minPayment + extraSnowball,
      elapsed + monthsToPay,
      [...path, target.id],
      strategy, priority, safestSub
    );
  }

  // Fallback (should not reach here)
  return { path, totalTime: elapsed };
}

export function getOptimalPathIds(
  debts: Debt[],
  additionalPay: number,
  strategy: Strategy,
  priority: PriorityType = 'NONE',
  safestSub: SafestSubStrategy = 'SMALLEST_FIRST'
) {
  if (debts.length === 0) return [];
  const result = simulatePath(debts, additionalPay, 0, [], strategy, priority, safestSub);
  return result.path;
}