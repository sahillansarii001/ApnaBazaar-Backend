/** Converts floating Rupee inputs via integer paise arithmetic to prevent IEEE-754 drift. */
export function roundRupees(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function toPaise(rupees: number): number {
  return Math.round((rupees + Number.EPSILON) * 100);
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function sumRupees(values: number[]): number {
  const totalPaise = values.reduce((accumulator, value) => accumulator + toPaise(value), 0);
  return paiseToRupees(totalPaise);
}

export function calculateCommissionSplit(
  grossAmount: number,
  commissionRate: number
): { platformCommission: number; netAmount: number } {
  const grossPaise = toPaise(grossAmount);
  const commissionPaise = Math.round(grossPaise * commissionRate);
  const netPaise = Math.max(0, grossPaise - commissionPaise);
  return {
    platformCommission: paiseToRupees(commissionPaise),
    netAmount: paiseToRupees(netPaise),
  };
}
