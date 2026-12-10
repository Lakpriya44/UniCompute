export const roundCredits = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
export const formatCredits = (n: number): string => n.toFixed(2);
