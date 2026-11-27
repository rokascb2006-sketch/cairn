export const CATS = {
  food: { e: '🍝', n: 'Food' },
  coffee: { e: '☕', n: 'Coffee' },
  drinks: { e: '🍹', n: 'Drinks' },
  transport: { e: '🚆', n: 'Transit' },
  stay: { e: '🛏️', n: 'Stay' },
  fun: { e: '🎟️', n: 'Fun' },
  groceries: { e: '🛒', n: 'Shop' },
  gifts: { e: '🎁', n: 'Gifts' },
  other: { e: '✦', n: 'Other' },
};

const RULES = [
  [/coffee|caf[eé]|espresso|past[eé]is|bakery|croissant|latte/i, 'coffee'],
  [/\b(beer|bar|drinks?|wine|cocktails?|pub|rooftop|gin|shots?)\b/i, 'drinks'],
  [/\b(dinner|lunch|brunch|restaurant|food|pizza|sushi|tacos?|burgers?|breakfast|meal|market|snacks?)\b/i, 'food'],
  [/\b(taxi|uber|bolt|train|bus|flights?|metro|tram|fuel|gas|parking|ferry|toll|car|transfer|airport)\b/i, 'transport'],
  [/\b(hotel|airbnb|hostel|stay|room|apartment|camping|villa)\b/i, 'stay'],
  [/\b(tickets?|museum|tour|fado|concert|palace|show|park|entry|club|spa|boat|cellar|excursion)\b/i, 'fun'],
  [/\b(groceries|grocery|supermarket|shop|store|pharmacy)\b/i, 'groceries'],
  [/\b(gifts?|souvenirs?|presents?|tiles)\b/i, 'gifts'],
];

export function guessCat(text) {
  for (const [re, c] of RULES) if (re.test(text || '')) return c;
  return 'other';
}
