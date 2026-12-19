import { sanitizeAuditMetadata } from '../audit.rules';
import { AuditMetadata } from '../audit.types';

describe('R15 bill suggestion audit metadata', () => {
  it('bill_created keeps the suggested flag only when it is exactly true', () => {
    const base = { kind: 'bill_created', billId: 'b1', billKind: 'card_statement', source: 'sms', amountMinor: 1200000 } as const;
    expect(sanitizeAuditMetadata({ ...base, suggested: true })).toEqual({ ...base, suggested: true });
    expect(sanitizeAuditMetadata({ ...base, suggested: 'yes' } as unknown as AuditMetadata)).toEqual(base);
    expect(sanitizeAuditMetadata(base)).toEqual(base);
  });

  it('bill_accepted keeps only the bill id', () => {
    const leaky = { kind: 'bill_accepted', billId: 'b1', payee: 'SECRET' } as unknown as AuditMetadata;
    expect(sanitizeAuditMetadata(leaky)).toEqual({ kind: 'bill_accepted', billId: 'b1' });
  });
});

describe('IOU edit audit metadata', () => {
  it('keeps ids, direction, amount and allow-listed field names only', () => {
    const leaky = {
      kind: 'iou_share_edited',
      shareId: 's1',
      personId: 'p1',
      direction: 'borrowed',
      amountMinor: 1000,
      fields: ['amountMinor', 'note', 'QA private note'],
      note: 'QA private note',
    } as unknown as AuditMetadata;
    expect(sanitizeAuditMetadata(leaky)).toEqual({
      kind: 'iou_share_edited',
      shareId: 's1',
      personId: 'p1',
      direction: 'borrowed',
      amountMinor: 1000,
      fields: ['amountMinor', 'note'],
    });
  });
});

