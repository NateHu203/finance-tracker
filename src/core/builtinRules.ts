type Builtin = { pattern: string; category?: string; exclude?: true };

const cat = (category: string, ...patterns: string[]): Builtin[] => patterns.map((pattern) => ({ pattern, category }));
const skip = (...patterns: string[]): Builtin[] => patterns.map((pattern) => ({ pattern, exclude: true }));

export const BUILTIN_RULES: Builtin[] = [
  // Card payments and moving money between own accounts never count as spending.
  ...skip("PAYMENT THANK YOU", "PAYMENT - THANK YOU", "AUTOPAY PAYMENT", "ONLINE PAYMENT", "MOBILE PAYMENT", "ROBINHOOD CARD PAYMENT",
    "ROBINHOOD CREDIT", "ONLINE BANKING TRANSFER", "TRANSFER TO SAV", "TRANSFER FROM SAV", "PAYMENT TO CRD", "PAYMENT FROM CHK",
    "ROBINHOOD CARD DES:PAYMENT", "ROBINHOOD DES:DEBITS", "ROBINHOOD DES:CREDITS"),
  ...cat("Transport", "UBER", "LYFT", "MTA", "BART", "CLIPPER", "PARKING", "SHELL OIL", "CHEVRON", "EXXON"),
  ...cat("Dining", "UBER EATS", "DOORDASH", "GRUBHUB", "STARBUCKS", "BLUE BOTTLE", "SWEETGREEN", "CHIPOTLE",
    "MCDONALD", "PANERA", "CAVA", "SHAKE SHACK", "PHILZ", "DUNKIN"),
  ...cat("Shopping", "AMZN", "AMAZON", "TARGET", "UNIQLO", "BEST BUY", "APPLE STORE", "IKEA", "NIKE"),
  ...cat("Household", "TRADER JOE", "WHOLEFDS", "WHOLE FOODS", "SAFEWAY", "COSTCO", "CVS", "WALGREENS", "H MART", "KROGER"),
  ...cat("Subscriptions", "SPOTIFY", "NETFLIX", "APPLE.COM/BILL", "HULU", "YOUTUBE PREMIUM", "CHATGPT", "OPENAI",
    "ANTHROPIC", "CLAUDE.AI", "ICLOUD", "GITHUB"),
];
