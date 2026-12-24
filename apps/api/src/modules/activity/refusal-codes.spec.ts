import { BadRequestException, HttpException } from '@nestjs/common';
import { pickCodes, refusalCodes } from './refusal-codes';

const refused = (body: Record<string, unknown>) => new HttpException(body, 409);

describe('the codes a refusal keeps in its log line', () => {
  it('keeps why it was refused', () => {
    expect(refusalCodes(refused({ code: 'IPD_CONFLICT', reason: 'HAS_DEPOSIT' }))).toEqual({
      errorCode: 'IPD_CONFLICT',
      reason: 'HAS_DEPOSIT',
    });
    expect(
      refusalCodes(refused({ code: 'IPD_INVALID', field: 'reason', reason: 'REQUIRED' })),
    ).toEqual({ errorCode: 'IPD_INVALID', reason: 'REQUIRED', field: 'reason' });
  });

  it('never keeps a value, an amount or anything the sender typed', () => {
    // an unknown key is whatever was sent: it is not a field name of ours
    expect(
      refusalCodes(refused({ code: 'IPD_INVALID', field: 'Ramesh', reason: 'UNKNOWN_FIELD' })),
    ).toEqual({ errorCode: 'IPD_INVALID', reason: 'UNKNOWN_FIELD' });
    expect(
      refusalCodes(
        refused({ code: 'IPD_CONFLICT', reason: 'REFUND_ABOVE_REFUNDABLE', refundablePaise: 500 }),
      ),
    ).toEqual({ errorCode: 'IPD_CONFLICT', reason: 'REFUND_ABOVE_REFUNDABLE' });
    expect(refusalCodes(refused({ code: 'some words', reason: 'Not allowed for Ravi' }))).toEqual(
      {},
    );
  });

  it('keeps nothing from an answer with no codes, or from a failure that is not a refusal', () => {
    expect(refusalCodes(new BadRequestException(['name must be a string']))).toEqual({});
    expect(refusalCodes(new Error('boom'))).toEqual({});
    expect(pickCodes(null)).toEqual({});
  });
});
