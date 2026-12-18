import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../common/clock';

export type StaffCredential = {
  name: string;
  email: string;
  staffCode: string;
  role: string;
  password: string;
};

/** How long the one-time passwords of an upload wait to be shown to the person who made it. */
export const CREDENTIAL_WAIT_MS = 15 * 60_000;

/**
 * The one-time passwords made when Indigo uploads staff. They live ONLY here, in the memory of the server:
 * never in the database, never in an import row, never in a log, never in an email. The person who made the
 * upload may take them ONCE (a second request gets nothing); after a few minutes they are gone for good. A
 * server restart also forgets them: the hospital's Super Admin can then send each person a reset link.
 */
@Injectable()
export class StaffCredentialVault {
  private readonly held = new Map<
    string,
    { hqUserId: string; items: StaffCredential[]; expiresAt: number }
  >();

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  private key(tenantId: string, batchId: string): string {
    return `${tenantId}|${batchId}`;
  }

  put(tenantId: string, batchId: string, hqUserId: string, items: StaffCredential[]): void {
    this.sweep();
    if (items.length === 0) {
      return;
    }
    this.held.set(this.key(tenantId, batchId), {
      hqUserId,
      items,
      expiresAt: this.clock.now().getTime() + CREDENTIAL_WAIT_MS,
    });
  }

  /** Hands the passwords over once and forgets them. Another person, a second ask or a late ask gets null. */
  take(tenantId: string, batchId: string, hqUserId: string): StaffCredential[] | null {
    this.sweep();
    const k = this.key(tenantId, batchId);
    const entry = this.held.get(k);
    if (!entry || entry.hqUserId !== hqUserId) {
      return null;
    }
    this.held.delete(k);
    return entry.items;
  }

  private sweep(): void {
    const now = this.clock.now().getTime();
    for (const [k, v] of this.held) {
      if (v.expiresAt <= now) {
        this.held.delete(k);
      }
    }
  }
}
