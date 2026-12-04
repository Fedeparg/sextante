import { BadRequestException } from '@nestjs/common';
import { DegiroParseError, parseDegiroCsv, type DegiroParseErrorCode } from '@sextante/core/imports/degiro';
import {
  parseTradeRepublicCsv,
  TradeRepublicParseError,
  type TradeRepublicParseErrorCode,
} from '@sextante/core/imports/trade-republic';
import type { ImportParseResult } from '@sextante/core/imports/types';

/**
 * A broker whose CSV export can be imported. Everything after `parse` (plan, write, idempotency)
 * is shared: positions are found by ISIN and this `broker` name, and lot ids carry the prefix.
 */
export interface BrokerImport {
  /** The positions' broker and the name shown in the plan and the result. */
  broker: string;
  /** Prefix of the `external_id`s, so two brokers' ids never collide. */
  externalIdPrefix: string;
  /** Parses the export; a file it cannot use is a 400 with a stable code. */
  parse(csv: string): ImportParseResult;
}

const TRADE_REPUBLIC_MESSAGES: Record<TradeRepublicParseErrorCode, string> = {
  EMPTY_FILE: 'El fichero está vacío o no contiene operaciones',
  MALFORMED_CSV: 'El fichero no es un CSV válido',
  NOT_TRADE_REPUBLIC: 'El fichero no es una exportación de transacciones de Trade Republic',
  TOO_MANY_ROWS: 'El fichero tiene demasiadas filas',
};

const DEGIRO_MESSAGES: Record<DegiroParseErrorCode, string> = {
  EMPTY_FILE: 'El fichero está vacío o no contiene operaciones',
  MALFORMED_CSV: 'El fichero no es un CSV válido',
  NOT_DEGIRO: 'El fichero no es una exportación de transacciones de DEGIRO',
  TOO_MANY_ROWS: 'El fichero tiene demasiadas filas',
  INVALID_ROW: 'Hay una fila que no se puede leer: no se ha importado nada',
  MIXED_CURRENCY: 'Un mismo ISIN aparece en dos divisas: no se ha importado nada',
};

export const TRADE_REPUBLIC_IMPORT: BrokerImport = {
  broker: 'Trade Republic',
  externalIdPrefix: 'trade-republic:',
  parse(csv) {
    try {
      return parseTradeRepublicCsv(csv);
    } catch (error) {
      if (error instanceof TradeRepublicParseError) {
        // The parser's message is in English for the logs; the user gets the code and a fixed text.
        throw new BadRequestException({ code: error.code, message: TRADE_REPUBLIC_MESSAGES[error.code] });
      }
      throw error;
    }
  },
};

export const DEGIRO_IMPORT: BrokerImport = {
  broker: 'DEGIRO',
  externalIdPrefix: 'degiro:',
  parse(csv) {
    try {
      return parseDegiroCsv(csv);
    } catch (error) {
      if (error instanceof DegiroParseError) {
        // Only the code, a fixed text and the line: never the row's content.
        throw new BadRequestException({
          code: error.code,
          message: DEGIRO_MESSAGES[error.code],
          ...(error.line === null ? {} : { line: error.line }),
        });
      }
      throw error;
    }
  },
};
