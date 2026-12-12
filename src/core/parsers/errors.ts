/** A file the app can't import. The message is shown to the user as-is. */
export class UnsupportedFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedFileError";
  }
}

export const NOT_A_STATEMENT = "This isn't a Robinhood or BoA statement.";
export const NO_TRANSACTIONS = "This statement has no transactions.";
