import { z } from 'zod';

import { amountSchema, quantitySchema, trimmedText } from '../../common/dto/primitives.js';

/** A destination fund the user does not hold yet: it is created with the transfer. */
const newFundSchema = z.strictObject({
  ticker: trimmedText(20).min(1).describe('Symbol or ISIN of the destination fund.'),
  name: trimmedText(100).optional().describe('Human-readable name (optional).'),
  broker: trimmedText(100).optional().describe('Broker or fund platform (optional).'),
});

/**
 * Body of POST /api/positions/:positionId/transfers: a fund transfer (traspaso, art. 94 LIRPF)
 * out of the route's position into an existing fund position (`toPositionId`) or a new one
 * (`newFund`), exactly one of them. Units out and units in differ because the money moves at each
 * fund's net asset value. No price is sent: the legs carry the source's cost.
 */
export const createFundTransferSchema = z
  .strictObject({
    toPositionId: z.uuid().optional().describe('Id of the destination fund position.'),
    newFund: newFundSchema.optional().describe('Destination fund to create, if the user does not hold it yet.'),
    quantity: quantitySchema.describe('Units that leave the source fund.'),
    receivedQuantity: quantitySchema.describe('Units received in the destination fund.'),
    /** Fees charged on the transfer: they raise the acquisition value of the units received. */
    fees: amountSchema.optional().describe('Transfer fees (optional).'),
    tradedAt: z.iso
      .date({ error: 'tradedAt debe ser una fecha real con el formato YYYY-MM-DD' })
      .describe('Transfer date in YYYY-MM-DD format.'),
    note: trimmedText(200).optional().describe('Free-text note (optional).'),
  })
  .refine((dto) => (dto.toPositionId === undefined) !== (dto.newFund === undefined), {
    error: 'Indica un fondo de destino: uno que ya tengas (toPositionId) o uno nuevo (newFund)',
    path: ['toPositionId'],
  });

export type CreateFundTransferDto = z.infer<typeof createFundTransferSchema>;
