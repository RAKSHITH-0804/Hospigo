import { Button } from '@/components/ui/button';
import { formatPaise } from '@/config/money';
import { staffCopy } from '@/config/staff-copy';
import type { AccountView } from '@/lib/ipd/types';
import { fill } from '@/lib/opd/clinical-format';

/**
 * Which refund buttons a person gets. Who may refund alone gets "Refund now", and "Ask for approval" only for
 * more than they may refund alone: their own waiting request would hold money they cannot decide.
 */
export function refundChoices(account: AccountView | null, canAskRefund: boolean) {
  const alone = account?.refundAlone ?? null;
  const refundable = account?.refundablePaise ?? 0;
  return {
    now: alone !== null && alone.maxPaise > 0,
    ask: canAskRefund && refundable > (alone?.maxPaise ?? 0),
    /** Something is said even without a button: why nothing can be refunded alone. */
    waiting: alone?.waitingPaise ?? 0,
    limited: alone !== null && refundable > alone.maxPaise ? alone.maxPaise : null,
  };
}

export function RefundActions({
  account,
  canAskRefund,
  onNow,
  onAsk,
}: {
  account: AccountView | null;
  canAskRefund: boolean;
  onNow: () => void;
  onAsk: () => void;
}) {
  const copy = staffCopy.ipd.money;
  const choices = refundChoices(account, canAskRefund);
  return (
    <>
      {choices.now ? (
        <Button type="button" variant="outline" onClick={onNow}>
          {copy.refundNow}
        </Button>
      ) : null}
      {choices.ask ? (
        <Button type="button" variant="outline" onClick={onAsk}>
          {account?.refundAlone ? copy.askForApproval : copy.requestRefund}
        </Button>
      ) : null}
      {choices.limited !== null ? (
        <p className="type-small text-muted-foreground">
          {choices.limited > 0
            ? fill(copy.aloneAbove, { amount: formatPaise(choices.limited) })
            : copy.aloneUsed}
        </p>
      ) : null}
      {choices.waiting > 0 ? (
        <p className="type-small text-muted-foreground">
          {fill(copy.waitingHolds, { amount: formatPaise(choices.waiting) })}
        </p>
      ) : null}
    </>
  );
}
