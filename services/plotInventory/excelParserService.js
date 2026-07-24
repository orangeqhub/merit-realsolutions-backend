'use strict';

/**
 * Excel parsing runs in the admin client (SheetJS).
 * The API accepts validated JSON rows from PlotBulkImport.
 */
class ExcelParserService {
  normalizeRows(rows = []) {
    return rows.map((row, index) => ({
      ...row,
      rowNumber: row.rowNumber ?? index + 1,
    }));
  }
}

module.exports = new ExcelParserService();
