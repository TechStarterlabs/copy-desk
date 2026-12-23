// The predefined checklist every brand gets. Edit this list to change it for all brands at once.
//  • key: a stable id. Ticks are stored against it, so never reuse a key for a different item.
//  • label: what people see. Renaming a label keeps the ticks.
//  • Removing an item hides it (its old ticks stay in the database and come back if the key is re-added).
// Brands can also have their own custom items, added on the brand page.
export const PREDEFINED_ITEMS = [
  { key: 'banner-image', label: 'Banner image' },
  { key: 'hero-image', label: 'Hero image' },
  { key: 'fixed-moments', label: 'Fixed moments' },
  { key: 'unfixed-moments', label: 'Unfixed moments' },
  { key: 'competitor-analysis', label: 'Competitor analysis' },
];

// Item keys as stored in checklist_ticks.item_key: "p:<key>" for predefined, "c:<id>" for custom items.
export const predefinedKey = (key) => `p:${key}`;
export const customKey = (id) => `c:${id}`;
export const PREDEFINED_KEYS = PREDEFINED_ITEMS.map((i) => predefinedKey(i.key));
