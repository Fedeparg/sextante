import { z } from 'zod';

import { amountSchema, quantitySchema, trimmedText } from '../../common/dto/primitives.js';

/**
 * Body of POST /api/positions/:positionId/transfers: a fund transfer (traspaso, art. 94 LIRPF)
 * out of the route's position into `toPositionId`. Units out and units in differ because the
 * money moves at each fund's net asset value. No price is sent: the legs carry the source's cost.
 */
export const createFundTransferSchema = z.strictObject({
  toPositionId: z.uuid().describe('Id of the destination fund position.'),
  quantity: quantitySchema.describe('Units that leave the source fund.'),
  receivedQuantity: quantitySchema.describe('Units received in the destination fund.'),
  /** Fees charged on the transfer: they raise the acquisition value of the units received. */
  fees: amountSchema.optional().describe('Transfer fees (optional).'),
  tradedAt: z.iso
    .date({ error: 'tradedAt debe ser una fecha real con el formato YYYY-MM-DD' })
    .describe('Transfer date in YYYY-MM-DD format.'),
  note: trimmedText(200).optional().describe('Free-text note (optional).'),
});

export type CreateFundTransferDto = z.infer<typeof createFundTransferSchema>;
