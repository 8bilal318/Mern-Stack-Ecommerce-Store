// Helpers used by the chatbot to turn a customer's free-text message into
// something we can search the product catalog with.
// Kept in its own file (no DB / network) so it is easy to test.

// Words that carry no product meaning (English + common Roman-Urdu fillers)
const STOPWORDS = new Set([
  "the", "and", "for", "you", "your", "with", "have", "has", "had", "are", "was",
  "were", "can", "could", "would", "should", "please", "pls", "plz", "wanna",
  "want", "need", "buy", "get", "give", "show", "tell", "provide", "some", "any",
  "me", "my", "i", "im", "ive", "this", "that", "these", "those", "what", "which",
  "who", "how", "when", "where", "why", "about", "details", "detail", "info",
  "information", "available", "availability", "there", "here", "also", "just",
  "like", "looking", "look", "find", "search", "products", "product", "item",
  "items", "store", "shop", "online", "from", "into", "than", "then", "them",
  "its", "does", "did", "doing", "will", "much", "many", "more", "most",
  // roman urdu
  "mujhe", "mujhay", "mjhe", "chahiye", "chahie", "chaiye", "kuch", "koi", "ki",
  "ka", "ke", "ko", "se", "me", "mein", "main", "hai", "hain", "ho", "hy", "han",
  "aur", "ya", "wala", "wali", "wale", "btao", "batao", "bataye", "dikhao",
  "dikhaye", "lena", "leni", "khareedna", "kharidna", "yar", "yr", "bhai",
]);

// Words that mean "I want the cheaper stuff"
const CHEAP_WORDS = new Set([
  "cheap", "cheaper", "cheapest", "less", "low", "lower", "lowest", "budget",
  "affordable", "discount", "discounted", "sale", "offer", "offers", "deal",
  "deals", "sasta", "sasti", "saste", "kam", "economical", "inexpensive",
]);

// Words that mean "I want the expensive / premium stuff"
const PREMIUM_WORDS = new Set([
  "expensive", "premium", "luxury", "costly", "highest", "mehnga", "mehngi",
]);

// Price words are not product words either, but they tell us the intent
const PRICE_WORDS = new Set(["price", "prices", "cost", "rate", "rates", "pricing"]);

export function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// "shirts" -> "shirt", "hoodies" -> "hoodie", "dresses" -> "dress"
export function singularize(word) {
  if (word.length <= 3) return word;
  if (word.endsWith("ies") && word.length > 4) return word.slice(0, -1); // hoodies -> hoodie
  if (/(ss|us|is)$/.test(word)) return word; // dress, bus, glasses stays safe
  if (/(ches|shes|xes|sses|zes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s")) return word.slice(0, -1);
  return word;
}

/**
 * Returns { terms, wantsCheap, wantsPremium }.
 *  terms        -> cleaned, singular search words (max 6)
 *  wantsCheap   -> customer asked for low-price items
 *  wantsPremium -> customer asked for expensive/premium items
 */
export function analyzeMessage(message) {
  const rawWords = String(message || "")
    .toLowerCase()
    .replace(/[^a-z0-9&\u0600-\u06FF\s]/gi, " ")
    .split(/\s+/)
    .filter(Boolean);

  let wantsCheap = false;
  let wantsPremium = false;
  const terms = [];

  for (const w of rawWords) {
    if (CHEAP_WORDS.has(w)) {
      wantsCheap = true;
      continue;
    }
    if (PREMIUM_WORDS.has(w)) {
      wantsPremium = true;
      continue;
    }
    if (PRICE_WORDS.has(w) || STOPWORDS.has(w)) continue;
    if (w.length < 3) continue;
    const term = singularize(w);
    if (!terms.includes(term)) terms.push(term);
  }

  return { terms: terms.slice(0, 6), wantsCheap, wantsPremium };
}

// The price a customer would actually pay
export const effectivePrice = (p) =>
  p.salePrice > 0 && p.salePrice < p.price ? p.salePrice : p.price;

/**
 * Rank products: more matching terms first, in-stock before out-of-stock,
 * then by price (low->high when the customer wants cheap, high->low for premium).
 */
export function rankProducts(products, { terms, wantsCheap, wantsPremium }) {
  const score = (p) => {
    const hay = `${p.title} ${p.category} ${p.brand}`.toLowerCase();
    const descHay = `${p.description || ""}`.toLowerCase();
    let s = 0;
    for (const t of terms) {
      if (hay.includes(t)) s += 2;
      else if (descHay.includes(t)) s += 1;
    }
    return s;
  };

  return [...products].sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    if (sb !== sa) return sb - sa;

    const stockA = a.totalStock > 0 ? 1 : 0;
    const stockB = b.totalStock > 0 ? 1 : 0;
    if (stockB !== stockA) return stockB - stockA;

    if (wantsCheap) return effectivePrice(a) - effectivePrice(b);
    if (wantsPremium) return effectivePrice(b) - effectivePrice(a);
    return 0;
  });
}

/**
 * A plain (no-AI) reply built only from catalog data. Used when the AI
 * service can't be reached, so the customer still gets something useful.
 */
export function buildFallbackReply(products, intent) {
  if (!products.length) {
    return "Sorry, I couldn't find matching products right now. Try a different keyword (for example: shirt, hoodie, shoes), or browse the Listing page.";
  }

  const lines = products.map((p) => {
    const price = effectivePrice(p);
    const wasPrice = price !== p.price ? ` (was $${p.price})` : "";
    const stock = p.totalStock > 0 ? "in stock" : "out of stock";
    return `• ${p.title} (${p.brand}) - $${price}${wasPrice}, ${stock}`;
  });

  const heading = intent?.wantsCheap
    ? "Here are the best-priced matches I found:"
    : "Here's what I found:";

  return `${heading}\n${lines.join("\n")}\n\nOpen the Listing page to see full details or add items to your cart.`;
}
