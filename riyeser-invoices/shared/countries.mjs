// Riyeser Invoices - the countries a business can invoice from.
//
// Each country sets the starting currency, the name of its sales tax, the
// rates offered on a new line, the name of the business tax number and the
// usual financial year. Rates are starting points: the business can add or
// change rates in Settings, and should confirm them with its accountant.
//
// Rates checked December 2026:
//   Australia GST 10%; New Zealand GST 15%; Fiji VAT 12.5% (from 1 Aug 2025,
//   FRCS); UK VAT 20/5/0; Ireland VAT 23/13.5/9/0; Singapore GST 9%;
//   Canada GST 5% (HST provinces add theirs); South Africa VAT 15%;
//   UAE VAT 5%; Papua New Guinea GST 10%; Samoa VAGST 15%.

export const DEFAULT_COUNTRY = 'AU';

// How an address is asked for in each country: the label for the town line,
// the region list (empty: typed freely), and the postcode label and pattern.
export const ADDRESS = {
  AU: { town: 'Suburb', region: 'State / Territory', regions: [['NSW', 'New South Wales'], ['VIC', 'Victoria'], ['QLD', 'Queensland'], ['WA', 'Western Australia'], ['SA', 'South Australia'], ['TAS', 'Tasmania'], ['ACT', 'Australian Capital Territory'], ['NT', 'Northern Territory']],
    postcode: 'Postcode', postcodePattern: /^\d{4}$/, postcodeHint: '2000', phoneHint: '0412 345 678', phoneCode: '+61', example: '12 Harbour Street, Sydney NSW 2000' },
  NZ: { town: 'Town / city', region: 'Region', regions: [['AUK', 'Auckland'], ['BOP', 'Bay of Plenty'], ['CAN', 'Canterbury'], ['GIS', 'Gisborne'], ['HKB', "Hawke's Bay"], ['MWT', 'Manawatū-Whanganui'], ['MBH', 'Marlborough'], ['NSN', 'Nelson'], ['NTL', 'Northland'], ['OTA', 'Otago'], ['STL', 'Southland'], ['TKI', 'Taranaki'], ['TAS', 'Tasman'], ['WKO', 'Waikato'], ['WGN', 'Wellington'], ['WTC', 'West Coast'], ['CIT', 'Chatham Islands']],
    postcode: 'Postcode', postcodePattern: /^\d{4}$/, postcodeHint: '1010', phoneHint: '021 123 4567', phoneCode: '+64', example: '10 Queen Street, Auckland 1010' },
  FJ: { town: 'Town / city', region: 'Division', regions: [['C', 'Central'], ['W', 'Western'], ['N', 'Northern'], ['E', 'Eastern']],
    postcode: '', postcodePattern: null, postcodeHint: '', phoneHint: '999 1234', phoneCode: '+679', example: '12 Victoria Parade, Suva' },
  GB: { town: 'Town / city', region: 'County', regions: [], postcode: 'Postcode', postcodePattern: /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i, postcodeHint: 'SW1A 1AA', phoneHint: '07123 456789', phoneCode: '+44', example: '1 High Street, London SW1A 1AA' },
  US: { town: 'City', region: 'State', regions: [], postcode: 'ZIP code', postcodePattern: /^\d{5}(-\d{4})?$/, postcodeHint: '94105', phoneHint: '(555) 123-4567', phoneCode: '+1', example: '1 Market St, San Francisco CA 94105' },
  CA: { town: 'City', region: 'Province', regions: [['AB', 'Alberta'], ['BC', 'British Columbia'], ['MB', 'Manitoba'], ['NB', 'New Brunswick'], ['NL', 'Newfoundland and Labrador'], ['NS', 'Nova Scotia'], ['ON', 'Ontario'], ['PE', 'Prince Edward Island'], ['QC', 'Quebec'], ['SK', 'Saskatchewan'], ['NT', 'Northwest Territories'], ['NU', 'Nunavut'], ['YT', 'Yukon']],
    postcode: 'Postal code', postcodePattern: /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i, postcodeHint: 'M5V 2T6', phoneHint: '(416) 555-0123', phoneCode: '+1', example: '1 King St W, Toronto ON M5V 2T6' },
};
const ADDRESS_DEFAULT = { town: 'Town / city', region: 'Region', regions: [], postcode: 'Postcode', postcodePattern: null, postcodeHint: '', phoneHint: '', phoneCode: '', example: '' };
export const addressOf = (code) => ADDRESS[code] || ADDRESS_DEFAULT;

export const COUNTRIES = [
  { code: 'AU', name: 'Australia', flag: '🇦🇺', currency: 'AUD', locale: 'en-AU', tax: 'GST', rates: [10, 0], taxId: 'ABN', taxIdHint: '12 345 678 901',
    bankCode: 'BSB', fyStartMonth: 7, fyLabel: '1 Jul – 30 Jun', taxReturn: 'BAS', invoiceTitle: 'Tax Invoice', payHint: 'Bank transfer (BSB and account) or PayID' },
  { code: 'NZ', name: 'New Zealand', flag: '🇳🇿', currency: 'NZD', locale: 'en-NZ', tax: 'GST', rates: [15, 0], taxId: 'GST number', taxIdHint: '123-456-789',
    bankCode: 'Bank account', fyStartMonth: 4, fyLabel: '1 Apr – 31 Mar', taxReturn: 'GST return', invoiceTitle: 'Tax Invoice', payHint: 'Bank transfer' },
  { code: 'FJ', name: 'Fiji', flag: '🇫🇯', currency: 'FJD', locale: 'en-FJ', tax: 'VAT', rates: [12.5, 0], taxId: 'TIN', taxIdHint: '50-12345-0-1',
    bankCode: 'Branch', fyStartMonth: 1, fyLabel: '1 Jan – 31 Dec', taxReturn: 'VAT return', invoiceTitle: 'Tax Invoice', payHint: 'Bank transfer or M-PAiSA' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧', currency: 'GBP', locale: 'en-GB', tax: 'VAT', rates: [20, 5, 0], taxId: 'VAT Reg No.', taxIdHint: 'GB123456789',
    bankCode: 'Sort code', fyStartMonth: 4, fyLabel: '6 Apr – 5 Apr', taxReturn: 'VAT return', invoiceTitle: 'VAT Invoice', payHint: 'Bank transfer (sort code and account)' },
  { code: 'IE', name: 'Ireland', flag: '🇮🇪', currency: 'EUR', locale: 'en-IE', tax: 'VAT', rates: [23, 13.5, 9, 0], taxId: 'VAT number', taxIdHint: 'IE1234567T',
    bankCode: 'IBAN', fyStartMonth: 1, fyLabel: '1 Jan – 31 Dec', taxReturn: 'VAT return', invoiceTitle: 'VAT Invoice', payHint: 'Bank transfer (IBAN)' },
  { code: 'SG', name: 'Singapore', flag: '🇸🇬', currency: 'SGD', locale: 'en-SG', tax: 'GST', rates: [9, 0], taxId: 'GST Reg No.', taxIdHint: 'M12345678X',
    bankCode: 'Bank code', fyStartMonth: 1, fyLabel: '1 Jan – 31 Dec', taxReturn: 'GST return', invoiceTitle: 'Tax Invoice', payHint: 'Bank transfer or PayNow' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦', currency: 'CAD', locale: 'en-CA', tax: 'GST', rates: [5, 13, 15, 0], taxId: 'Business number', taxIdHint: '123456789 RT0001',
    bankCode: 'Transit number', fyStartMonth: 1, fyLabel: '1 Jan – 31 Dec', taxReturn: 'GST/HST return', invoiceTitle: 'Invoice', payHint: 'Bank transfer or Interac e-Transfer' },
  { code: 'US', name: 'United States', flag: '🇺🇸', currency: 'USD', locale: 'en-US', tax: 'Sales tax', rates: [0], taxId: 'EIN', taxIdHint: '12-3456789',
    bankCode: 'Routing number', fyStartMonth: 1, fyLabel: '1 Jan – 31 Dec', taxReturn: 'Sales tax return', invoiceTitle: 'Invoice', payHint: 'Bank transfer (ACH)' },
  { code: 'ZA', name: 'South Africa', flag: '🇿🇦', currency: 'ZAR', locale: 'en-ZA', tax: 'VAT', rates: [15, 0], taxId: 'VAT number', taxIdHint: '4123456789',
    bankCode: 'Branch code', fyStartMonth: 3, fyLabel: '1 Mar – 28 Feb', taxReturn: 'VAT return', invoiceTitle: 'Tax Invoice', payHint: 'EFT' },
  { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪', currency: 'AED', locale: 'en-AE', tax: 'VAT', rates: [5, 0], taxId: 'TRN', taxIdHint: '100123456700003',
    bankCode: 'IBAN', fyStartMonth: 1, fyLabel: '1 Jan – 31 Dec', taxReturn: 'VAT return', invoiceTitle: 'Tax Invoice', payHint: 'Bank transfer (IBAN)' },
  { code: 'PG', name: 'Papua New Guinea', flag: '🇵🇬', currency: 'PGK', locale: 'en-PG', tax: 'GST', rates: [10, 0], taxId: 'TIN', taxIdHint: '500012345',
    bankCode: 'BSB', fyStartMonth: 1, fyLabel: '1 Jan – 31 Dec', taxReturn: 'GST return', invoiceTitle: 'Tax Invoice', payHint: 'Bank transfer' },
  { code: 'WS', name: 'Samoa', flag: '🇼🇸', currency: 'WST', locale: 'en-WS', tax: 'VAGST', rates: [15, 0], taxId: 'TIN', taxIdHint: '123456',
    bankCode: 'Branch', fyStartMonth: 7, fyLabel: '1 Jul – 30 Jun', taxReturn: 'VAGST return', invoiceTitle: 'Tax Invoice', payHint: 'Bank transfer' },
  { code: 'XX', name: 'Another country', flag: '🌐', currency: 'USD', locale: 'en-US', tax: 'Tax', rates: [0], taxId: 'Tax number', taxIdHint: '',
    bankCode: 'Bank code', fyStartMonth: 1, fyLabel: '1 Jan – 31 Dec', taxReturn: 'Tax return', invoiceTitle: 'Invoice', payHint: 'Bank transfer' },
];

// Shown as cards on the welcome screen, in this order.
export const FEATURED = ['AU', 'NZ', 'FJ'];

export const countryOf = (code) => COUNTRIES.find((c) => c.code === code) || COUNTRIES.find((c) => c.code === DEFAULT_COUNTRY);

// Currencies offered on an invoice (the business's own first).
export const CURRENCIES = ['AUD', 'NZD', 'FJD', 'USD', 'GBP', 'EUR', 'SGD', 'CAD', 'ZAR', 'AED', 'PGK', 'WST', 'JPY', 'CNY', 'INR'];
