import { useState } from 'react';
import { Building2, FileText, BarChart3, Shield, ChevronRight, ChevronLeft, Check, ArrowRight, Image, PenTool } from 'lucide-react';
import { saveProfile, setRegionMode, getEnabledModules, setEnabledModules, setBusinessType, patchInvoiceDefaults, applyTypeTerms } from '../store';
import { getStatesForCountry, getCountryConfig, detectCountryFromBrowser, createEmptyAccount, gstinFill, COUNTRIES, DEFAULT_COUNTRY, FINANCIAL_YEAR } from '../utils';
import { BUSINESS_TYPES, applyBusinessType, wizardResult } from '../utils/businessTypes';
import { getPrintSettings, savePrintSettings } from '../utils/printSettings';
import { toast } from './Toast';
import HelpButton from './HelpButton';

const STEPS = [
  { id: 'welcome', title: 'Country & business', icon: FileText },
  { id: 'business', title: 'Business details', icon: Building2 },
  { id: 'bank', title: 'Bank & logo', icon: Shield },
  { id: 'ready', title: 'You\'re All Set!', icon: BarChart3 },
];

export default function WelcomeGuide({ onComplete }) {
  const [step, setStep] = useState(0);
  // Riyeser: a new business starts in Australia, or the country Windows is set
  // to when that's one we know (en-NZ gives New Zealand, and so on).
  const [profile, setProfile] = useState({
    businessName: '', address: '', city: '', pin: '', state: '', country: detectCountryFromBrowser() || DEFAULT_COUNTRY, gstin: '', pan: '',
    email: '', phone: '', bankName: '', accountNumber: '', ifsc: '', swift: '',
    logo: '', signature: '', upiId: '', googleClientId: '', googleDriveFolder: 'Riyeser Invoices',
    // v1.10.83 - asked here, with the logo; on unless they untick it.
    showInMenu: true,
  });
  // Riyeser: the region follows the country picked (India turns on India's
  // GST screens; anywhere else uses that country's tax). "Both" stays in Settings.
  const region = profile.country === 'India' ? 'india' : 'international';
  const pickCountry = (name) => setProfile(p => ({ ...p, country: name, state: p.country === name ? p.state : '' }));
  // v1.10.86 - the business type is asked here (it was a second wizard after
  // this one): it sets the features, the print style and the starting terms.
  const [biz, setBiz] = useState('');
  const [saving, setSaving] = useState(false);
  const cc = getCountryConfig(profile.country);
  const stateOptions = getStatesForCountry(profile.country);

  const handleChange = (e) => {
    const { name, value } = e.target;
    // v1.10.86 - a full GSTIN fills in the state and PAN (empty ones only).
    setProfile(p => ({ ...p, [name]: value, ...(name === 'gstin' && p.country === 'India' ? gstinFill(p, value) : {}) }));
  };

  // v1.10.86 - the business type, as the old second wizard applied it, plus
  // the starting terms. Also marks the first-run setup done.
  const applySetup = () => {
    if (biz) {
      setEnabledModules(applyBusinessType(biz, getEnabledModules()));
      setBusinessType(biz);
      applyTypeTerms(biz).catch(() => {});
    }
    const { printSettings, invoiceDefaults } = wizardResult(getPrintSettings(), { biz });
    savePrintSettings(printSettings);
    if (biz) patchInvoiceDefaults(invoiceDefaults);
  };

  const handleFileUpload = (field) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 500 * 1024) {
        toast('Image must be under 500KB', 'warning');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => setProfile(p => ({ ...p, [field]: reader.result }));
      reader.readAsDataURL(file);
    };
    input.click();
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      setRegionMode(region);
      // Mirror the wizard's flat bank/UPI inputs into a single payment account
      // so the multi-account manager has a starting entry. If the user
      // skipped all bank fields, we don't create an empty account — they can
      // add one later in Settings.
      const hasBank = profile.bankName || profile.accountNumber || profile.ifsc || profile.swift || profile.upiId;
      const profileToSave = hasBank ? {
        ...profile,
        paymentAccounts: [{
          ...createEmptyAccount(profile.bankName || 'Default account'),
          bankName: profile.bankName || '',
          accountNumber: profile.accountNumber || '',
          ifsc: profile.ifsc || '',
          swift: profile.swift || '',
          upiId: profile.upiId || '',
          isDefault: true,
          isActive: true,
        }],
      } : profile;
      await saveProfile(profileToSave);
      applySetup();
      localStorage.setItem('freegstbill_onboarded', 'true');
      toast('Setup complete! Start creating invoices.', 'success');
      onComplete(profileToSave);
    } catch {
      toast('Failed to save. Try again.', 'error');
    }
    setSaving(false);
  };

  const handleSkip = async () => {
    // Riyeser: skipping still keeps the country picked (Australia unless changed).
    try { setRegionMode(region); await saveProfile(profile); } catch { /* fill in later in Settings */ }
    applySetup();
    localStorage.setItem('freegstbill_onboarded', 'true');
    onComplete(null);
  };

  const canProceed = () => {
    if (step === 1) return profile.businessName.trim().length > 0;
    return true;
  };

  return (
    <div style={{ minHeight: 'calc(100vh / var(--ui-zoom, 1))', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'clamp(0.75rem, 3vw, 2rem)', background: 'var(--bg-primary)' }}>
      <div style={{ maxWidth: step === 0 ? '1120px' : '680px', width: '100%' }}>
        {/* Progress */}
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', justifyContent: 'center' }}>
          {STEPS.map((s, i) => (
            <div key={s.id} style={{
              width: i === step ? '3rem' : '2rem', height: '4px', borderRadius: '2px',
              background: i <= step ? 'var(--primary)' : 'var(--border-color)',
              transition: 'all 0.3s ease',
            }} />
          ))}
        </div>

        {/* v1.10.86 - the padding shrinks on a phone; the buttons at the bottom
            stay on screen (sticky), so Get Started is never below the fold. */}
        <div className={`glass-panel ${step === 0 ? 'welcome-card' : ''}`} style={{ padding: step === 0 ? 0 : 'clamp(1.1rem, 4vw, 2.25rem)', paddingBottom: 0 }}>

          {/* Step 0 - Riyeser: the country comes first (Australia picked to start),
              then the kind of business. A navy panel carries the Riyeser logo. */}
          {step === 0 && (
            <div className="welcome-split">
              <aside className="welcome-side">
                <div className="welcome-logo">
                  <img src="/riyeser-wordmark.svg" alt="Riyeser" width="103" height="32" />
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <img src="/favicon.svg" alt="" width="40" height="40" />
                    <b style={{ fontSize: '1.05rem', color: '#0f1d3d' }}>Invoices</b>
                  </div>
                </div>
                <div>
                  <h1 style={{ margin: 0, fontSize: 'clamp(1.4rem, 3.2vw, 1.85rem)', lineHeight: 1.15, color: '#fff', letterSpacing: '-0.4px' }}>Let&apos;s get you invoicing. <HelpButton title="Welcome" doc="first-run#welcome" size={16} /></h1>
                  <p style={{ margin: '0.6rem 0 0', color: '#c9d3ea', lineHeight: 1.55, fontSize: '0.92rem' }}>Two quick choices and you&apos;re in. You can change any of this later in Settings.</p>
                </div>
                <ol className="welcome-steps">
                  <li className="on"><span>1</span>Your country</li>
                  <li className="on"><span>2</span>Your kind of business</li>
                  <li><span>3</span>Business name &amp; logo (optional)</li>
                </ol>
                <div className="welcome-safe">
                  <Shield size={18} />
                  <div><b>Your data stays on this PC</b><div>Works offline. No account needed to start. Backups you control.</div></div>
                </div>
              </aside>

              <div className="welcome-main">
                <section aria-labelledby="wg-country">
                  <h2 id="wg-country" className="welcome-q">1 · Where is your business?</h2>
                  <p className="welcome-sub">Sets your currency, tax, tax number and financial year.</p>
                  <div role="radiogroup" aria-label="Country" className="welcome-countries">
                    {FEATURED.map(([name, flag]) => {
                      const c = getCountryConfig(name);
                      const on = profile.country === name;
                      return (
                        <button key={name} type="button" role="radio" aria-checked={on} onClick={() => pickCountry(name)}
                          className={`welcome-country ${on ? 'on' : ''}`} title={`Invoice from ${name}`}>
                          {name === DEFAULT_COUNTRY && <span className="welcome-default">Default</span>}
                          <span className="welcome-country-top"><span style={{ fontSize: '1.35rem' }}>{flag}</span><b>{name}</b><span className="welcome-radio">{on && <Check size={13} />}</span></span>
                          <span className="welcome-country-meta">{c.currency} · {c.taxLabel} {Math.max(...c.taxRates)}% · {c.taxIdLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                  <label className="welcome-other">Somewhere else?
                    <select className="form-input" value={FEATURED.some(([n]) => n === profile.country) ? '' : profile.country}
                      onChange={(e) => pickCountry(e.target.value || DEFAULT_COUNTRY)} aria-label="Choose another country">
                      <option value="">Choose a country…</option>
                      {COUNTRIES.filter(c => !FEATURED.some(([n]) => n === c.name)).map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                    </select>
                  </label>
                  <div className="welcome-facts">
                    <div><span>Currency</span><b>{cc.currency} ({cc.currencySymbol})</b></div>
                    <div><span>Tax</span><b>{cc.taxLabel} {Math.max(...cc.taxRates)}%</b></div>
                    <div><span>Tax number</span><b>{cc.taxIdLabel}</b></div>
                    <div><span>Financial year</span><b>{FINANCIAL_YEAR[profile.country] || 'Set in Settings'}</b></div>
                  </div>
                </section>

                <section aria-labelledby="wg-biz">
                  <h2 id="wg-biz" className="welcome-q">2 · What kind of business do you run? <HelpButton title="Business type" doc="first-run#business-type" size={16} /></h2>
                  <p className="welcome-sub">We&apos;ll switch on the screens you need and hide the rest. Nothing is ever deleted; change it any time in Settings.</p>
                  <div className="welcome-types">
                    {BUSINESS_TYPES.map(t => (
                      <button key={t.id} type="button" onClick={() => setBiz(biz === t.id ? '' : t.id)} aria-pressed={biz === t.id}
                        title={biz === t.id ? `Unselect ${t.label}` : `Pick ${t.label} as your business type`}
                        className={`welcome-type ${biz === t.id ? 'on' : ''}`}>
                        <b>{t.label}</b>
                        <span>{t.hint}</span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* Step 1: Business Details */}
          {step === 1 && (
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>Business Details <HelpButton title="Business Details" doc="first-run#business-details" size={16} /></h2>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
                This info appears on every invoice you generate. You can change it anytime in Settings.
              </p>

              <div style={{ display: 'grid', gap: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">Business Name *</label>
                  <input type="text" name="businessName" className="form-input" value={profile.businessName} onChange={handleChange}
                    placeholder={profile.country === 'India' ? 'e.g. Sharma Consultants Pvt. Ltd.' : 'e.g. Coral Coast Plumbing Pty Ltd'} />
                </div>

                <div className="form-group">
                  <label className="form-label">Address</label>
                  <textarea name="address" className="form-input" rows={2} value={profile.address} onChange={handleChange}
                    placeholder={profile.country === 'India' ? 'e.g. 42, MG Road, Sector 15, Gurugram 122001' : 'e.g. 12 Harbour Street, Sydney NSW 2000'} />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">{cc.taxIdLabel}</label>
                    <input type="text" name="gstin" className="form-input" value={profile.gstin} onChange={handleChange}
                      placeholder={cc.taxIdPlaceholder} maxLength={20} style={{ textTransform: 'uppercase' }} />
                    <span className="field-hint">Leave blank if not registered for tax.{profile.country === 'India' && ' Typing your GSTIN fills in the state and PAN.'}</span>
                  </div>
                  <div className="form-group">
                    <label className="form-label">{cc.stateLabel}</label>
                    {stateOptions.length > 0 ? (
                      <select name="state" className="form-input" value={profile.state} onChange={handleChange}>
                        <option value="">Select {cc.stateLabel.toLowerCase()}</option>
                        {stateOptions.map(s => <option key={s} value={s}>{s}</option>)}
                      </select>
                    ) : (
                      <input type="text" name="state" className="form-input" value={profile.state} onChange={handleChange} placeholder={cc.stateLabel} />
                    )}
                    {profile.country === 'India' && <span className="field-hint">Needed for auto CGST/SGST vs IGST</span>}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: profile.country === 'India' ? '1fr 1fr' : '1fr', gap: '1rem' }}>
                  {profile.country === 'India' && <div className="form-group">
                    <label className="form-label">PAN</label>
                    <input type="text" name="pan" className="form-input" value={profile.pan} onChange={handleChange}
                      placeholder="AAAAA1234A" maxLength={10} style={{ textTransform: 'uppercase' }} />
                  </div>}
                  <div className="form-group">
                    <label className="form-label">Phone</label>
                    <input type="text" name="phone" className="form-input" value={profile.phone} onChange={handleChange}
                      placeholder={profile.country === 'India' ? '+91 98765 43210' : 'e.g. 0412 345 678'} />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Email</label>
                  <input type="email" name="email" className="form-input" value={profile.email} onChange={handleChange}
                    placeholder="billing@yourbusiness.com" />
                </div>
              </div>
            </div>
          )}

          {/* Step 2: Bank & UPI */}
          {step === 2 && (
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>{region === 'india' ? 'Bank & UPI Details' : 'Bank details & logo'} <HelpButton title="Bank details" doc="first-run#bank-upi" size={16} /></h2>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '1.5rem' }}>
                Shown on your invoices so clients know where to pay. Optional — you can add this later.
              </p>

              <div style={{ display: 'grid', gap: '1rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">Bank Name</label>
                    <input type="text" name="bankName" className="form-input" value={profile.bankName} onChange={handleChange}
                      placeholder={region === 'india' ? 'e.g. HDFC Bank' : 'e.g. Commonwealth Bank'} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Account Number</label>
                    <input type="text" name="accountNumber" className="form-input" value={profile.accountNumber} onChange={handleChange}
                      placeholder={region === 'india' ? 'e.g. 12345678901234' : 'e.g. 1234 5678'} />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">{cc.bankLabel || 'IFSC Code'}</label>
                    <input type="text" name="ifsc" className="form-input" value={profile.ifsc} onChange={handleChange}
                      placeholder={region === 'india' ? 'e.g. HDFC0001234' : (profile.country === 'Australia' ? 'e.g. 062-000' : '')} style={{ textTransform: 'uppercase' }} />
                  </div>
                  {region === 'india' && <div className="form-group">
                    <label className="form-label">UPI ID</label>
                    <input type="text" name="upiId" className="form-input" value={profile.upiId} onChange={handleChange}
                      placeholder="e.g. business@upi" />
                    <span className="field-hint">Auto-generates QR code on invoices</span>
                  </div>}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">Business Logo</label>
                    <button type="button" className="btn btn-secondary" onClick={() => handleFileUpload('logo')}
                      title="Choose a picture of your logo to print on your bills"
                      style={{ width: '100%', justifyContent: 'center' }}>
                      <Image size={16} /> {profile.logo ? 'Change Logo' : 'Upload Logo'}
                    </button>
                    {profile.logo && <img src={profile.logo} alt="Logo" style={{ height: '40px', marginTop: '0.5rem', objectFit: 'contain' }} />}
                    <span className="field-hint">PNG/JPG, max 500KB</span>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer', marginTop: '0.6rem' }}>
                      <input type="checkbox" checked={!!profile.showInMenu}
                        onChange={(e) => setProfile(prev => ({ ...prev, showInMenu: e.target.checked }))}
                        style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--primary)' }} />
                      <span>Show my business name and logo in the app&apos;s menu (top left)</span>
                    </label>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Digital Signature</label>
                    <button type="button" className="btn btn-secondary" onClick={() => handleFileUpload('signature')}
                      title="Choose a picture of your signature to print on your bills"
                      style={{ width: '100%', justifyContent: 'center' }}>
                      <PenTool size={16} /> {profile.signature ? 'Change Signature' : 'Upload Signature'}
                    </button>
                    {profile.signature && <img src={profile.signature} alt="Signature" style={{ height: '40px', marginTop: '0.5rem', objectFit: 'contain' }} />}
                    <span className="field-hint">PNG/JPG, max 500KB</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Ready */}
          {step === 3 && (
            <div style={{ textAlign: 'center' }}>
              <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem' }}>
                <Check size={32} color="white" />
              </div>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.75rem', color: 'var(--text-primary)' }}>You're All Set! <HelpButton title="You're All Set" doc="first-run#all-set" size={16} /></h2>
              <p style={{ color: 'var(--text-secondary)', marginBottom: '2rem', lineHeight: 1.6 }}>
                Your business profile is ready. Here's what to do next:
              </p>

              <div style={{ textAlign: 'left', marginBottom: '2rem' }}>
                {(region === 'india' ? [
                  { num: '1', title: 'Create your first invoice', desc: 'Click "New Invoice" in the sidebar. Pick invoice type, add client details and line items.' },
                  { num: '2', title: 'Download or share', desc: 'Generate PDF, share via WhatsApp or email. UPI QR auto-appears if you added your UPI ID.' },
                  { num: '3', title: 'Check GST reports', desc: 'After a few invoices, open "GST Returns" in the sidebar. Your GSTR-1, GSTR-3B and HSN summary are built from them.' },
                  { num: '4', title: 'File GST returns', desc: 'Download the GSTR-1 JSON from GST Returns and upload it on the GST portal. The Filing Guide tab there walks you through it.' },
                ] : [
                  { num: '1', title: 'Create your first invoice', desc: 'Click "New Invoice" in the sidebar. Pick the client, add what you sold and the ' + cc.taxLabel + ' is worked out for you.' },
                  { num: '2', title: 'Download or share', desc: 'Save it as a PDF, print it, or send it by email.' },
                  { num: '3', title: 'Record payments', desc: 'When a client pays, open Receipts and record it. The Dashboard shows who still owes you.' },
                  { num: '4', title: 'Check your ' + cc.taxLabel, desc: 'Open "' + cc.taxLabel + ' Returns" in the sidebar for the ' + cc.taxLabel + ' you collected and paid' + (profile.country === 'Australia' ? ', ready for your BAS.' : '.') },
                ]).map((item) => (
                  <div key={item.num} style={{ display: 'flex', gap: '1rem', padding: '0.75rem 0', borderBottom: '1px solid var(--border-color)' }}>
                    <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'var(--primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.8rem', fontWeight: 700, flexShrink: 0 }}>
                      {item.num}
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-primary)' }}>{item.title}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>{item.desc}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ padding: '1rem', borderRadius: '8px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', marginBottom: '1.5rem' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                  All your data is stored locally in the <code style={{ background: 'var(--border-color)', padding: '0.1rem 0.3rem', borderRadius: '3px' }}>data/</code> folder on this computer. Nothing is sent to any server. You can export a full backup anytime from Settings.
                </div>
              </div>
            </div>
          )}

          {/* Navigation - v1.10.86: sticky, so the next button is always on screen. */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '1.25rem', padding: '0.85rem 0', borderTop: '1px solid var(--border-color)', position: 'sticky', bottom: 0, background: 'linear-gradient(var(--card-bg), var(--card-bg)), var(--bg-primary)', zIndex: 1 }}>
            <div>
              {step === 0 && (
                <button className="btn btn-secondary" onClick={handleSkip} style={{ fontSize: '0.85rem' }}
                  title="Skip setup and open the app; fill in details later in Settings">
                  Skip for now ({profile.country})
                </button>
              )}
              {step > 0 && step < 3 && (
                <button className="btn btn-secondary" onClick={() => setStep(step - 1)} title="Go back to the previous step">
                  <ChevronLeft size={16} /> Back
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.75rem' }}>
              {step < 3 && (
                <button className="btn btn-primary" onClick={() => setStep(step + 1)} disabled={!canProceed()}
                  title={canProceed() ? 'Go to the next step' : 'Type your business name first'}>
                  {step === 0 ? 'Continue' : 'Next'} <ChevronRight size={16} />
                </button>
              )}
              {step === 2 && (
                <button className="btn btn-secondary" onClick={() => setStep(3)} style={{ fontSize: '0.85rem' }}
                  title="Skip the bank and logo details; add them later in Settings">
                  Skip, I'll add later
                </button>
              )}
              {step === 3 && (
                <button className="btn btn-primary" onClick={handleFinish} disabled={saving}
                  title="Save your business details and start making bills">
                  {saving ? 'Saving...' : 'Start Billing'} <ArrowRight size={16} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Step labels */}
        <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem 1.5rem', flexWrap: 'wrap', marginTop: '1rem' }}>
          {STEPS.map((s, i) => (
            <div key={s.id} style={{ fontSize: '0.7rem', color: i === step ? 'var(--primary)' : 'var(--text-muted)', fontWeight: i === step ? 600 : 400, transition: 'all 0.3s' }}>
              {s.title}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
