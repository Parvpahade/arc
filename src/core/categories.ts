import type { Rule } from './types';
export const EXPENSE_CATS = ['Food', 'Groceries', 'Transport', 'Fuel', 'Shopping', 'Entertainment', 'Education', 'Bills', 'Rent', 'Health', 'Subscriptions', 'Travel', 'Personal', 'Cash Withdrawal', 'Bank Charges', 'Other'];
export const INCOME_CATS = ['Family Support', 'Salary', 'Freelance', 'Interest', 'Refund', 'Other Income'];
const WORDS: [string, RegExp][] = [
  ['Bank Charges', /\b(bank charges?|sms charges?|annual fee|late fee|amb charges?|min(imum)? bal(ance)? charges?|non[- ]maint\w*|finance charges?|gst on|processing fee|markup fee|service charges?|penalty|atm charges?)\b/i],
  ['Subscriptions', /\b(netflix|spotify|hotstar|jiocinema|prime video|amazon prime|youtube premium|google one|icloud|apple\.com\/bill|apple services|apple media|chatgpt|openai|claude|anthropic|notion|canva|adobe|github|linkedin|subscriptions?|zee5|sonyliv|audible)\b/i],
  ['Fuel', /\b(petrol|diesel|fuel|hpcl|bpcl|iocl|indian ?oil|bharat petroleum|hindustan petroleum|shell|nayara|cng|petroleum|filling station|gas station)\b/i],
  ['Groceries', /\b(grocer\w*|kirana|blinkit|zepto|instamart|bigbasket|dmart|d-mart|avenue supermarts|reliance (fresh|smart)|jiomart|more (retail|supermarket)|star bazaar|ratnadeep|supermarket|super market|milk|dairy|vegetables?|sabzi|sabji|fruits?|doodh|ration|provision)\b/i],
  ['Food', /\b(food|lunch|dinner|breakfast|brunch|snacks?|tea|chai|coffee|cafe|café|restaurants?|dhaba|hotel food|canteen|mess|tiffin|swiggy|zomato|eatsure|dominos?|domino's|pizza|burger|mcdonald'?s?|kfc|subway|starbucks|ccd|chaayos|haldiram'?s?|bakery|bakers|sweets?|mithai|juice|ice ?cream|biryani|momos?|maggi|khana|nashta|samosa|vada ?pav|dosa|thali|paratha|eatery|kitchen|foods|behrouz|faasos|theobroma|barbeque|roll)\b/i],
  ['Travel', /\b(flights?|airlines?|indigo|air ?india|akasa|spicejet|vistara|makemytrip|goibibo|cleartrip|yatra|ixigo|irctc|train|railways?|redbus|bus ticket|hotels?|oyo|airbnb|booking\.com|agoda|hostel ?world|trip|holiday|visa fee)\b/i],
  ['Transport', /\b(uber|ola|olacabs|rapido|namma yatri|auto|rickshaw|taxi|cab|metro|bus|parking|toll|fastag|dmrc|bmtc|msrtc|blusmart|petrol pump|bike service|scooter|puncture)\b/i],
  ['Health', /\b(pharmacy|pharma|chemist|medical|medicines?|dawa|doctor|hospital|clinic|apollo|1mg|pharmeasy|netmeds|medplus|practo|lab|diagnostics?|dentist|gym|cult\.?fit|cultfit|protein|whey|physio)\b/i],
  ['Education', /\b(college|school|university|tuition|course|udemy|coursera|books?|stationery|stationary|exam|fees?|xerox|print ?outs?|photocopy|unacademy|physics ?wallah|library|notebook|pens?)\b/i],
  ['Rent', /\b(rent|landlord|pg|hostel|deposit for room|nobroker|kiraya)\b/i],
  ['Bills', /\b(electricity|bijli|water bill|gas bill|broadband|wifi|wi-fi|internet|recharge|mobile bill|postpaid|prepaid|airtel|jio|vodafone|vi|bsnl|act fibernet|msedcl|mahadiscom|bescom|tata power|adani|dth|tata play|insurance|lic|emi|bill|bills|billdesk|bbps|indane|hp gas)\b/i],
  ['Entertainment', /\b(movies?|cinema|pvr|inox|bookmyshow|concert|games?|gaming|steam|playstation|xbox|party|club|pub|bar|bowling|event|district|turf|cricket|netplay)\b/i],
  ['Shopping', /\b(amazon|flipkart|myntra|ajio|meesho|nykaa|zara|h&m|h ?and ?m|uniqlo|decathlon|croma|reliance digital|vijay sales|ikea|lifestyle|westside|zudio|trends|pantaloons|shoppers stop|shopping|clothes|shirts?|t-?shirts?|jeans|shoes?|sneakers?|headphones?|earphones?|airpods|earbuds|phone|laptop|charger|cable|mouse|keyboard|watch|bag|electronics|gift|snitch|souled store|bewakoof|lenskart)\b/i],
  ['Personal', /\b(salon|haircut|barber|parlou?r|spa|grooming|urban ?company|laundry|dry ?clean\w*|perfume|cosmetics)\b/i],
];
const INCOME_WORDS: [string, RegExp][] = [
  ['Interest', /\b(interest|int\.? ?pd|int\.? credit|dividend)\b/i],
  ['Refund', /\b(refund|cashback)\b/i],
  ['Salary', /\b(salary|sal|payroll|stipend|wages)\b/i],
  ['Freelance', /\b(freelance|client|invoice|project payment|upwork|fiverr)\b/i],
  ['Family Support', /\b(pocket money|papa|dad|father|mummy|mom|mother|family|bhai|brother|bhaiya|sister|didi|parents?|dadi|dada|nana|nani|chacha|mama|ghar se|home)\b/i],
];
export const ruleKey = (desc: string) => desc.toLowerCase().replace(/[^a-z\u0900-\u097f ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
export function guessCategory(desc: string, kind: 'expense' | 'income', rules: Rule[] = []): { category: string; known: boolean } {
  const k = ruleKey(desc);
  if (k.length > 1) { const r = rules.find((x) => !x.deleted && x.id === `${kind}:${k}`); if (r) return { category: r.category, known: true }; }
  const text = desc.replace(/[_*/]+/g, ' ');
  for (const [c, re] of kind === 'expense' ? WORDS : INCOME_WORDS) if (re.test(text)) return { category: c, known: true };
  return { category: kind === 'expense' ? 'Other' : 'Other Income', known: false };
}
