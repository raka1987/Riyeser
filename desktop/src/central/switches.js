// Riyeser Central's on/off switches, in one place so the home screen and the first run always agree.
//
// LINK_OFFICE_ON: Riyeser Link Office is off while it's redesigned (owner, 3 Dec 2026). While it's off, Central doesn't
// offer it (an installed copy is still shown, so it can be removed) and the first run never installs it. Set it back to
// true when the new version ships.
//
// APPS_ON: no programs while Riyeser is rebuilt (owner, 9 Dec 2026: "remove apps, we're going to start fresh, all new").
// While it's off, Central offers no programs to install (programs already on the PC are still shown, so they can be
// opened, updated or removed) and the first run installs nothing: it goes straight to the business's details. The
// Control centre hides Applications, Billing and Shops (control-centre.js). Set it back to true to bring them back.
module.exports = { LINK_OFFICE_ON: false, APPS_ON: false };
