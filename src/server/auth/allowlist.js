// The STARTING list of who can sign in to Copy Desk. People are managed by admins on the Team page (add, edit,
// remove); this file only seeds a database: at start-up, anyone below who is not in the `users` table yet is added
// (src/server/db/bootstrap.js → syncAllowlist). Editing or deleting a line here changes nobody who already exists.
//
//  • Role rule: supervisor-level designations and above are 'admin'; everyone else is 'member'.
//  • tech@thestarterlabs.com is always admin. That is enforced in code (PERMANENT_ADMIN below), so it can't be
//    removed or demoted from here, even by mistake.

export const PERMANENT_ADMIN = 'tech@thestarterlabs.com';

export const ALLOWLIST = [
  { name: 'Tech (system)', designation: 'System', email: 'tech@thestarterlabs.com', role: 'admin' },
  { name: 'Razeen Pistawala', designation: 'Testing', email: 'razeen.pistawala@thestarterlabs.com', role: 'admin' },
  { name: 'Armaan Farooqi', designation: 'Copy Supervisor', email: 'armaan.farooqi@thestarterlabs.com', role: 'admin' },
  { name: 'Shristi Bagaria', designation: 'Associate Copy Supervisor', email: 'shristi.bagaria@thestarterlabs.com', role: 'admin' },
  { name: 'Sneha Tiwari', designation: 'Associate Copy Supervisor', email: 'sneha.tiwari@thestarterlabs.com', role: 'admin' },
  { name: 'Aryan Londe', designation: 'Senior Content Writer', email: 'aryan.londe@thestarterlabs.com', role: 'member' },
  { name: 'Hamza Zainulabedin Tinwala', designation: 'Senior Content Writer', email: 'hamza.tinwala@thestarterlabs.com', role: 'member' },
  { name: 'Jash Kundalia', designation: 'Senior Copywriter', email: 'jash.kundalia@thestarterlabs.com', role: 'member' },
  { name: 'Nigel Monteiro', designation: 'Senior Copywriter', email: 'nigel.monteiro@thestarterlabs.com', role: 'member' },
  { name: 'Chhanak Khandelwal', designation: 'Copywriter', email: 'chhanak.khandelwal@thestarterlabs.com', role: 'member' },
  { name: 'Rajlaxmi Kaulavkar', designation: 'Copywriter', email: 'rajlaxmi.kaulavkar@thestarterlabs.com', role: 'member' },
  { name: 'Ritika Acharya', designation: 'Copywriter', email: 'ritika.acharya@thestarterlabs.com', role: 'member' },
  { name: 'Siddhi Somani', designation: 'Copywriter', email: 'siddhi.somani@thestarterlabs.com', role: 'member' },
  { name: 'Swasti Pandya', designation: 'Copywriter', email: 'swasti.pandya@thestarterlabs.com', role: 'member' },
  { name: 'Snehal Shevade', designation: 'Junior Content Writer', email: 'snehal.shevade@thestarterlabs.com', role: 'member' },
  { name: 'Rukhsar Shajuddin Shaikh', designation: 'Copy Intern', email: 'rukhsar.shaikh@thestarterlabs.com', role: 'member' },
];

// The list as it will be stored: lower-case emails, valid roles, no duplicates, and the permanent admin always present
// as admin whatever the list above says.
export function normalizedAllowlist() {
  const byEmail = new Map();
  for (const p of ALLOWLIST) {
    const email = String(p.email || '').trim().toLowerCase();
    if (!email) continue;
    byEmail.set(email, {
      email,
      name: String(p.name || email.split('@')[0]).trim().slice(0, 80),
      designation: String(p.designation || '').trim().slice(0, 80),
      role: p.role === 'admin' ? 'admin' : 'member',
    });
  }
  const tech = byEmail.get(PERMANENT_ADMIN);
  byEmail.set(PERMANENT_ADMIN, { email: PERMANENT_ADMIN, name: tech?.name || 'Tech (system)', designation: tech?.designation || 'System', role: 'admin' });
  return [...byEmail.values()];
}
