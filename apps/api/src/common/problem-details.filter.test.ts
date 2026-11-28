import { describe, expect, it } from 'vitest';
import { databaseErrorFields } from './problem-details.filter';

/** Shaped like Prisma's errors: a name, a code and a meta object. */
function prismaError(code: string, meta: Record<string, unknown>): Error {
  return Object.assign(new Error('Raw query failed. Code: `22P02`. Message: `invalid input syntax for type uuid: "KAFKA-1"`'), { name: 'PrismaClientKnownRequestError', code, meta });
}

describe('database error fields in the error log (T-187b)', () => {
  it('names an expired transaction and its timing', () => {
    expect(databaseErrorFields(prismaError('P2028', { operation: 'query', timeout: 5000, timeTaken: 5878 }))).toEqual({ prismaCode: 'P2028', txTimeoutMs: 5000, txTimeTakenMs: 5878 });
  });

  it('names a failed raw query by its SQLSTATE, never by its message or values', () => {
    const fields = databaseErrorFields(
      prismaError('P2010', { driverAdapterError: { cause: { kind: 'postgres', originalCode: '22P02', originalMessage: 'invalid input syntax for type uuid: "KAFKA-1"' } } }),
    );
    expect(fields).toEqual({ prismaCode: 'P2010', dbCode: '22P02', dbErrorKind: 'postgres' });
    expect(JSON.stringify(fields)).not.toContain('KAFKA');
  });

  it('adds nothing for other errors or odd shapes', () => {
    expect(databaseErrorFields(new Error('boom'))).toEqual({});
    expect(databaseErrorFields('boom')).toEqual({});
    expect(databaseErrorFields(prismaError('not a code', { code: 'invalid input "x"', timeout: '5000' }))).toEqual({});
  });
});
