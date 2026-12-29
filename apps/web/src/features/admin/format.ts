import type { UsageRow } from '@spacefit/contracts';

/** Tarifs de repère pour le coût estimé (relevés le 24/12/2026, cahier des charges §9). Une estimation, pas une facture. */
const USD_PER_COMPUTE_SECOND = 5 / (200 * 90);
const USD_PER_GB_MONTH = 0.014;
const GB = 1024 ** 3;

const number = new Intl.NumberFormat('fr-FR');
const oneDecimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const twoDecimals = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatCount = (value: number): string => number.format(value);

/** Taille lisible : « 2,1 Go », « 480 Mo ». */
export function formatBytes(bytes: number): string {
  if (bytes >= GB) return `${oneDecimal.format(bytes / GB)} Go`;
  if (bytes >= 1024 ** 2) return `${number.format(Math.round(bytes / 1024 ** 2))} Mo`;
  return bytes > 0 ? `${number.format(Math.max(1, Math.round(bytes / 1024)))} ko` : '0 Mo';
}

export const bytesToGb = (bytes: number): number => Math.round((bytes / GB) * 10) / 10;
export const gbToBytes = (gb: number): number => Math.round(gb * GB);

export const formatMinutes = (seconds: number): string => number.format(Math.round(seconds / 60));

/** Coût estimé d'une ligne de consommation, en dollars : calcul et stockage. */
export function estimateCost(row: Pick<UsageRow, 'computeSeconds' | 'storageBytes'>): number {
  return row.computeSeconds * USD_PER_COMPUTE_SECOND + (row.storageBytes / GB) * USD_PER_GB_MONTH;
}

export const formatUsd = (value: number): string => `${twoDecimals.format(value)} $`;

/** Part de chaque ligne dans le coût total, en pourcentage entier. Total nul : parts nulles. */
export function costShares(rows: readonly Pick<UsageRow, 'computeSeconds' | 'storageBytes'>[]): number[] {
  const costs = rows.map(estimateCost);
  const total = costs.reduce((sum, cost) => sum + cost, 0);
  return costs.map((cost) => (total > 0 ? Math.round((cost / total) * 100) : 0));
}

const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayMonthYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTime = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Jour au format `AAAA-MM-JJ` rendu « 29 déc. ». */
export const formatDay = (day: string): string => dayMonth.format(new Date(`${day.slice(0, 10)}T00:00:00Z`));
export const formatDate = (iso: string): string => dayMonthYear.format(new Date(iso));
export const formatDateTime = (iso: string): string => dateTime.format(new Date(iso));
