// Riyeser Invoices - users, roles and plans. The same rules as the online database (online/invoices-online.sql),
// so the app hides what a role can't do, and the PC refuses it too.
export const ROLES = {
  owner: { label: 'Owner', about: 'Everything, including users and the plan' },
  manager: { label: 'Manager', about: 'Everything except users and the plan' },
  staff: { label: 'Staff', about: 'Clients, quotes, invoices and payments' },
  accountant: { label: 'Accountant', about: 'Sees everything, changes nothing. Free: not counted' },
};
export const STAFF_KINDS = ['customers', 'documents', 'payments'];

// Plans (US$ a month): Individual 1 user $10; Team up to 5 users $20, and $5 for each user over 5.
export const PLANS = {
  individual: { label: 'Individual', users: 1, price: 10 },
  team: { label: 'Team', users: 5, price: 20, extraPrice: 5 },
};
export const planLimit = (plan, extra = 0) => (plan === 'individual' ? 1 : 5 + Math.max(0, Number(extra) || 0));
export const planPrice = (plan, extra = 0) => (plan === 'individual' ? 10 : 20 + 5 * Math.max(0, Number(extra) || 0));

// Can this role change records of this kind? (Reading is open to every role.)
export const canWrite = (role, kind) => !role || role === 'owner' || role === 'manager' || (role === 'staff' && STAFF_KINDS.includes(kind));
export const canSettings = (role) => !role || role === 'owner' || role === 'manager';
export const canUsers = (role) => !role || role === 'owner';

// Screens a role doesn't see in the menu.
export function roleHidden(role) {
  if (role === 'staff') return ['recurring', 'products', 'purchases', 'suppliers', 'expenses', 'cash', 'reports', 'tax', 'income-tax', 'incometax'];
  return [];
}
