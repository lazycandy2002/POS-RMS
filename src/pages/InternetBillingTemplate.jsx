// ─── INTERNET INVOICE PRINT TEMPLATE ──────────────────────────────────────────
// A4 portrait. Uses the same .rms-page class as the quotation template so the
// "Save as PNG" routine works unchanged.
// One invoice per client: each plan / subscriber account is its own row.

export function InternetInvoicePrintTemplate({
  invoice,
  payments = [],
  previousBalance = 0,
  logoSrc = "",
}) {
  const fmt = (n) =>
    n != null
      ? `\u20b1${Number(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : "\u2014"

  // date-only values: avoid timezone shifts
  const fmtDate = (d) =>
    d
      ? new Date(String(d).split("T")[0] + "T00:00:00").toLocaleDateString("en-PH", {
          year: "numeric", month: "long", day: "numeric",
        })
      : "\u2014"

  const client = invoice?.clients
  // plan lines: accept array/object, and fall back to legacy single-plan invoices
  const rawItems = invoice?.internet_invoice_items
  const fetchedItems = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : []
  const legacyItem = invoice?.plan_name
    ? {
        id: "legacy",
        plan_name: invoice.plan_name,
        speed_mbps: invoice.speed_mbps,
        monthly_rate: invoice.monthly_rate,
        quantity: invoice.quantity,
        cycle_months: invoice.cycle_months,
        period_start: invoice.period_start,
        period_end: invoice.period_end,
        internet_subscribers: invoice.internet_subscribers,
      }
    : null
  const items = fetchedItems.length ? fetchedItems : legacyItem ? [legacyItem] : []
  const subs = items.map(i => i.internet_subscribers).filter(Boolean)

  const cycleOf = (m) => m === 1 ? "Monthly" : m === 3 ? "Quarterly" : m === 6 ? "Semi-annual" : "Annual"
  const lineAmt = (it) =>
    (Number(it.monthly_rate) || 0) * Math.max(1, Number(it.quantity) || 1) * Math.max(1, Number(it.cycle_months) || 1)
  const pad = (n) => String(n).padStart(2, "0")

  const serviceAmount = items.reduce((s, it) => s + lineAmt(it), 0)
  const otherCharges = Number(invoice?.other_charges) || 0
  const discount = Number(invoice?.discount) || 0
  const currentCharges = serviceAmount + otherCharges - discount
  const paid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0)
  const invoiceBalance = currentCharges - paid
  const totalDue = invoiceBalance + (Number(previousBalance) || 0)
  const isPaid = invoice?.status === "Paid"
  const isVoid = invoice?.status === "Void"

  const periodLabel = invoice
    ? `${fmtDate(invoice.period_start)} \u2013 ${fmtDate(invoice.period_end)}`
    : "\u2014"

  const invNo = invoice?.invoice_no ? `INV-${String(invoice.invoice_no).padStart(6, "0")}` : "\u2014"
  const accNo = [...new Set(subs.map(s => s.account_no).filter(Boolean))].join(", ") || "\u2014"
  const address = subs.find(s => s.service_address)?.service_address
  const contact = subs.find(s => s.contact_no)?.contact_no

  // number the extra rows after the plan rows
  const otherNo = pad(items.length + 1)
  const discountNo = pad(items.length + 1 + (otherCharges > 0 ? 1 : 0))

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        .rms-print-wrapper {
          background: #d1d5db; min-height: 100vh; display: flex;
          justify-content: center; align-items: flex-start; padding: 32px 16px;
        }
        .rms-page {
          font-family: 'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif;
          background: #ffffff; color: #000000;
          width: 210mm; min-height: 297mm;
          padding: 12mm 15mm; margin: 0 auto;
          font-size: 10pt; line-height: 1.4;
          display: flex; flex-direction: column;
          position: relative;
          box-shadow: 0 4px 40px rgba(0,0,0,0.22);
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        @media print {
          @page { size: A4 portrait; margin: 0; }
          html, body { margin: 0; padding: 0; background: #ffffff; }
          .rms-print-wrapper { background: #ffffff !important; padding: 0 !important; min-height: unset; }
          .rms-page { width: 210mm !important; min-height: 297mm !important; padding: 12mm 15mm !important; box-shadow: none !important; margin: 0 !important; }
        }

        .q-letterhead { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 8pt; border-bottom: 2px solid #000; margin-bottom: 5pt; }
        .q-logo-area { display: flex; align-items: center; gap: 10pt; }
        .q-logo-img { width: 64pt; height: 64pt; object-fit: contain; display: block; flex-shrink: 0; }
        .q-company-name { font-size: 10pt; font-weight: 800; letter-spacing: 0.5pt; line-height: 1.1; }
        .q-company-address { font-size: 7pt; color: #333; margin-top: 2pt; line-height: 1.6; }
        .q-company-contact { text-align: right; font-size: 7pt; color: #333; line-height: 1.7; }

        .q-title-row { text-align: center; margin: 12pt 0 10pt; }
        .q-title { font-size: 15pt; font-weight: 900; text-decoration: underline; text-transform: uppercase; letter-spacing: 3pt; }

        .rms-meta-row { display: flex; justify-content: space-between; align-items: stretch; gap: 12pt; margin-bottom: 12pt; }
        .rms-left-box-wrap { flex: 1; display: flex; flex-direction: column; gap: 6pt; justify-content: center; }
        .left-field-label { font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5pt; color: #555; margin-bottom: 1pt; }
        .left-field-value { font-size: 9pt; font-weight: 600; line-height: 1.4; }
        .left-field-value.customer-val { font-weight: 800; font-size: 10pt; }
        .left-field-value.muted { font-weight: 400; font-size: 8pt; color: #333; }

        .rms-meta-box-wrap { width: 200pt; flex-shrink: 0; }
        .rms-meta-table { border-collapse: collapse; width: 100%; font-size: 8.5pt; border: 1px solid #e0e0e0; }
        .rms-meta-table td { padding: 4pt 8pt; border-bottom: 1px solid #e0e0e0; }
        .rms-meta-table tr:last-child td { border-bottom: none; }
        .meta-key {
          font-weight: 700; text-transform: uppercase; font-size: 7pt;
          background-color: #f8f8f8 !important; white-space: nowrap; width: 62pt;
          -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;
        }
        .meta-val { font-weight: 600; }

        .q-table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
        .q-table thead tr { border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; }
        .q-table thead th { padding: 5pt 6pt; text-align: left; font-weight: 700; font-size: 7.5pt; text-decoration: underline; border-right: 1px solid #ccc; }
        .q-table thead th:last-child { border-right: none; }
        .q-table thead th.center { text-align: center; }
        .q-table thead th.right { text-align: right; }
        .q-table tbody tr { border-bottom: 1px solid #e0e0e0; }
        .q-table tbody tr:last-child { border-bottom: 1.5px solid #000; }
        .q-table tbody td { padding: 5pt 6pt; vertical-align: top; border-right: 1px solid #eee; }
        .q-table tbody td:last-child { border-right: none; }
        .q-table tbody td.center { text-align: center; vertical-align: middle; }
        .q-table tbody td.right { text-align: right; vertical-align: middle; }
        .q-table tbody tr.filler td { height: 18pt; border-bottom: 1px solid #eee; }
        .item-name { font-weight: 600; font-size: 8.5pt; line-height: 1.3; }
        .item-desc { font-size: 7pt; color: #555; margin-top: 1.5pt; line-height: 1.4; }

        .q-totals-wrap { display: flex; justify-content: flex-end; border-bottom: 1.5px solid #000; margin-bottom: 12pt; }
        .q-totals-table { width: 215pt; border-collapse: collapse; font-size: 8.5pt; table-layout: fixed; }
        .q-totals-table td { padding: 4pt 6pt; border-top: 1px solid #e0e0e0; }
        .q-totals-table tr.grand td { font-weight: 800; font-size: 10pt; border-top: 1.5px solid #000; }
        .q-totals-table tr.due td {
          font-weight: 900; font-size: 11pt; border-top: 2px solid #000;
          background-color: #f0f0f0 !important;
          -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;
        }
        .q-totals-table td.right { text-align: right; width: 85pt; }
        .q-totals-table td.label { font-weight: 700; width: 130pt; }
        .q-totals-table td.label .sub { font-weight: 400; font-size: 7pt; color: #555; }

        .q-validity-section { font-size: 8.5pt; line-height: 1.8; margin-bottom: 4pt; }

        .q-signatory { display: flex; justify-content: space-between; margin-top: 14pt; padding-top: 5pt; font-size: 8.5pt; }
        .q-sig-line { width: 160pt; border-bottom: 1px solid #000; height: 24pt; margin-top: 16pt; }
        .q-sig-sub { font-size: 7.5pt; color: #333; }

        .stamp {
          position: absolute; top: 74mm; right: 22mm;
          border: 3px solid #15803d; color: #15803d; border-radius: 6pt;
          padding: 3pt 14pt; font-size: 20pt; font-weight: 900; letter-spacing: 4pt;
          transform: rotate(-12deg); opacity: 0.7;
        }
        .stamp.void { border-color: #b91c1c; color: #b91c1c; }
      `}</style>

      <div className="rms-print-wrapper">
        <div className="rms-page" id="rms-internet-invoice-print">

          {isPaid && <div className="stamp">PAID</div>}
          {isVoid && <div className="stamp void">VOID</div>}

          {/* ── LETTERHEAD ── */}
          <div className="q-letterhead">
            <div className="q-logo-area">
              <img
                src={logoSrc || "/Logo2.png"}
                alt="RMS Logo"
                className="q-logo-img"
                onError={e => { e.target.style.display = "none" }}
              />
              <div>
                <div className="q-company-name">RMS Information Technology Solutions</div>
                <div className="q-company-address">
                  Aurora Bataan Highway, Digos City, Davao del Sur, Philippines 8002
                </div>
              </div>
            </div>
            <div className="q-company-contact">
              Telephone No. 0950 274 2565<br />
              rmsitsolutions08@gmail.com
            </div>
          </div>

          {/* ── TITLE ── */}
          <div className="q-title-row">
            <span className="q-title">Internet Billing Statement</span>
          </div>

          {/* ── META ── */}
          <div className="rms-meta-row">
            <div className="rms-left-box-wrap">
              <div>
                <div className="left-field-label">Bill To</div>
                <div className="left-field-value customer-val">{client?.full_name ?? "[Subscriber]"}</div>
              </div>
              <div>
                <div className="left-field-label">Service Address</div>
                <div className="left-field-value muted">{address || "\u2014"}</div>
              </div>
              <div>
                <div className="left-field-label">Contact No.</div>
                <div className="left-field-value muted">{contact || "\u2014"}</div>
              </div>
            </div>

            <div className="rms-meta-box-wrap">
              <table className="rms-meta-table">
                <tbody>
                  <tr>
                    <td className="meta-key">Invoice No.</td>
                    <td className="meta-val" style={{ fontFamily: "monospace", fontWeight: 800 }}>{invNo}</td>
                  </tr>
                  <tr>
                    <td className="meta-key">Account No.</td>
                    <td className="meta-val" style={{ fontFamily: "monospace" }}>{accNo}</td>
                  </tr>
                  <tr>
                    <td className="meta-key">Date Issued</td>
                    <td className="meta-val">{fmtDate(invoice?.created_at)}</td>
                  </tr>
                  <tr>
                    <td className="meta-key">Period</td>
                    <td className="meta-val" style={{ fontSize: "7.5pt" }}>{periodLabel}</td>
                  </tr>
                  <tr>
                    <td className="meta-key">Due Date</td>
                    <td className="meta-val" style={{ fontWeight: 800 }}>{fmtDate(invoice?.due_date)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* ── CHARGES TABLE ── */}
          <table className="q-table">
            <thead>
              <tr>
                <th style={{ width: "30pt", textAlign: "center" }}>No.</th>
                <th>Description</th>
                <th className="center" style={{ width: "30pt" }}>Qty</th>
                <th className="right" style={{ width: "72pt" }}>Rate</th>
                <th className="right" style={{ width: "72pt" }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => {
                const m = Math.max(1, Number(it.cycle_months) || 1)
                const q = Math.max(1, Number(it.quantity) || 1)
                const r = Number(it.monthly_rate) || 0
                const s = it.internet_subscribers
                return (
                  <tr key={it.id ?? idx}>
                    <td className="center" style={{ color: "#999" }}>{pad(idx + 1)}</td>
                    <td>
                      <div className="item-name">
                        Internet Service {"\u2014"} {it.plan_name || "Plan"}
                        {it.speed_mbps ? ` (${it.speed_mbps} Mbps)` : ""}
                      </div>
                      <div className="item-desc">
                        {cycleOf(m)} subscription{m > 1 ? ` (${m} months × ${fmt(r)})` : ""}{q > 1 ? ` · ${q} connections` : ""} for {fmtDate(it.period_start)} {"\u2013"} {fmtDate(it.period_end)}
                      </div>
                      {s?.account_no && (
                        <div className="item-desc">
                          Account: {s.account_no}{s.pppoe_username ? ` · Username: ${s.pppoe_username}` : ""}
                        </div>
                      )}
                    </td>
                    <td className="center">{q}</td>
                    <td className="right">{fmt(r * m)}</td>
                    <td className="right" style={{ fontWeight: 700 }}>{fmt(lineAmt(it))}</td>
                  </tr>
                )
              })}
              {otherCharges > 0 && (
                <tr>
                  <td className="center" style={{ color: "#999" }}>{otherNo}</td>
                  <td>
                    <div className="item-name">Other Charges</div>
                    {invoice?.other_charges_note && <div className="item-desc">{invoice.other_charges_note}</div>}
                  </td>
                  <td className="center">1</td>
                  <td className="right">{fmt(otherCharges)}</td>
                  <td className="right" style={{ fontWeight: 700 }}>{fmt(otherCharges)}</td>
                </tr>
              )}
              {discount > 0 && (
                <tr>
                  <td className="center" style={{ color: "#999" }}>{discountNo}</td>
                  <td><div className="item-name">Discount</div></td>
                  <td className="center">1</td>
                  <td className="right">{"\u2212"} {fmt(discount)}</td>
                  <td className="right" style={{ fontWeight: 700 }}>{"\u2212"} {fmt(discount)}</td>
                </tr>
              )}
              {[...Array(3)].map((_, i) => (
                <tr className="filler" key={`f-${i}`}>
                  <td> </td><td> </td><td> </td><td> </td><td> </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* ── TOTALS ── */}
          <div className="q-totals-wrap">
            <table className="q-totals-table">
              <tbody>
                <tr className="grand">
                  <td className="label">Current Charges</td>
                  <td className="right">{fmt(currentCharges)}</td>
                </tr>
                {payments.map((p, i) => (
                  <tr key={p.id ?? i}>
                    <td className="label">
                      Payment Received
                      <div className="sub">
                        {fmtDate(p.payment_date)}{p.method ? ` \u00b7 ${p.method}` : ""}{p.reference_no ? ` \u00b7 ${p.reference_no}` : ""}
                      </div>
                    </td>
                    <td className="right">{"\u2212"} {fmt(p.amount)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="label">Balance of this Invoice</td>
                  <td className="right">{fmt(invoiceBalance)}</td>
                </tr>
                {previousBalance > 0 && (
                  <tr>
                    <td className="label">
                      Previous Unpaid Balance
                      <div className="sub">Earlier invoices not yet settled</div>
                    </td>
                    <td className="right">+ {fmt(previousBalance)}</td>
                  </tr>
                )}
                <tr className="due">
                  <td className="label">Total Amount Due</td>
                  <td className="right">{fmt(totalDue)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* ── PAYMENT INSTRUCTIONS ── */}
          <div className="q-validity-section">
            <strong>How to Pay:</strong> Payment may be made in cash at our office or by deposit / transfer to the accounts below. Please send your proof of payment and account number to rmsitsolutions08@gmail.com.<br />
            <div style={{ marginTop: "6px", paddingLeft: "12px" }}>
              <strong>Account Name:</strong> RMS Information Technology Solutions<br />
              <strong>Bank:</strong> Banco de Oro (BDO)<br />
              <strong>Acct. No:</strong> 0106-8010-5492
            </div>
            <div style={{ marginTop: "6px", paddingLeft: "12px" }}>
              <strong>Account Name:</strong> RMS Information Technology Solutions<br />
              <strong>Bank:</strong> Rizal Commercial Banking Corporation (RCBC)<br />
              <strong>Acct. No:</strong> 7591-13443-7
            </div>
          </div>

          <div className="q-validity-section">
            <strong>Due Date:</strong> {fmtDate(invoice?.due_date)}. Kindly settle on or before the due date to avoid service interruption.
            {invoice?.remarks && (<><br /><strong>Remarks:</strong> {invoice.remarks}</>)}
          </div>

          {/* ── SIGNATORY ── */}
          <div className="q-signatory">
            <div>
              <div style={{ fontSize: "8.5pt", marginBottom: "2pt" }}>Prepared by:</div>
              <div className="q-sig-line"></div>
              <div style={{ fontWeight: 800, fontSize: "8.5pt", marginTop: "3pt" }}>RMS Information Technology Solutions</div>
            </div>
            <div>
              <div style={{ fontSize: "8.5pt", marginBottom: "2pt" }}>Payment Received by:</div>
              <div className="q-sig-line" style={{ marginLeft: "auto" }}></div>
              Authorized Signature
              <div className="q-sig-sub" style={{ marginTop: "5pt" }}>Date:</div>
            </div>
          </div>

        </div>
      </div>
    </>
  )
}