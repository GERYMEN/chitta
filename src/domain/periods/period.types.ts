export type Period = '1M' | '3M' | '6M' | '9M' | '1Y';

export interface PeriodRange {
  from: Date;
  to: Date;
}

/**
 * A chosen range that overrides the 1M…1Y presets (configured on Insights,
 * shared app-wide). `month` = one calendar month; `custom` = an arbitrary
 * From/To span. Stored as epoch ms so it serialises into persisted filters.
 */
export interface PeriodOverride {
  kind: 'month' | 'custom';
  fromMs: number;
  toMs: number;
}
