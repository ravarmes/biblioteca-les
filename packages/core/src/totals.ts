type NumericKey<Row> = { [Key in keyof Row]: Row[Key] extends number ? Key : never }[keyof Row];

/** Total of one numeric column of a report (ADR-0036): the grand total is always the sum of the rows shown. */
export function sumColumn<Row>(rows: readonly Row[], column: NumericKey<Row>): number {
  return rows.reduce((total, row) => total + (row[column] as number), 0);
}
