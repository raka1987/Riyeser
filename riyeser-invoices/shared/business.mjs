// Riyeser Invoices - kinds of business. Each one tucks away the screens it
// doesn't need (they stay one click away in Settings -> Menu).
export const BUSINESS_TYPES = [
  { id: 'trades', label: 'Trades & services', hint: 'Quotes, jobs, labour and parts.', hide: [] },
  { id: 'retail', label: 'Shop or retail', hint: 'Products, stock, suppliers.', hide: ['recurring'] },
  { id: 'professional', label: 'Professional services', hint: 'Hours, fees, retainers.', hide: ['products', 'purchases', 'suppliers'] },
  { id: 'hospitality', label: 'Food & hospitality', hint: 'Catering, events, cafés.', hide: ['recurring'] },
  { id: 'wholesale', label: 'Wholesale or trading', hint: 'Buy and sell goods in bulk.', hide: [] },
  { id: 'freelancer', label: 'Freelancer / sole trader', hint: 'Simple invoices, few screens.', hide: ['products', 'purchases', 'suppliers', 'cash'] },
  { id: 'everything', label: 'Something else', hint: 'Show everything.', hide: [] },
];
export const hiddenScreens = (settings = {}) => settings.menuHidden
  ?? (BUSINESS_TYPES.find((t) => t.id === settings.businessType)?.hide || []);
