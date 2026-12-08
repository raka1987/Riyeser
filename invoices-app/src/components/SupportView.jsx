// Riyeser: About Riyeser Invoices (replaces the original project's Support page).
export default function SupportView() {
  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <h2 style={{ marginTop: 0 }}>About Riyeser Invoices</h2>
      <p>Riyeser Invoices is part of Riyeser: Windows programs for small businesses. Your data stays on your own PC.</p>
      <p>Help and updates: <a href="https://riyeser.com" target="_blank" rel="noopener noreferrer">riyeser.com</a>. Riyeser Central keeps your Riyeser programs up to date.</p>
      <h3>Open source</h3>
      <p style={{ fontSize: '0.9rem' }}>
        Riyeser Invoices is built on Free GST Billing Software by DiceCodes
        (<a href="https://github.com/IamRamgarhia/Free-GST-Billing-Software" target="_blank" rel="noopener noreferrer">github.com/IamRamgarhia/Free-GST-Billing-Software</a>),
        used under the MIT licence. Copyright (c) 2026 DiceCodes.
      </p>
    </div>
  );
}
