import { useState, useEffect, useRef } from "react"
import DashboardLayout from "../layout/DashboardLayout.jsx"
import { supabase } from "../supabaseClient"
import { InternetInvoicePrintTemplate } from "./InternetBillingTemplate.jsx"

const SUB_STATUSES = ["Active", "Suspended", "Disconnected"]
const INV_STATUSES = ["Unpaid", "Partial", "Paid", "Void"]
const PAY_METHODS = ["Cash", "Bank Transfer", "Cheque", "GCash"]
const CYCLES = [
  { v: 1, label: "Monthly" },
  { v: 3, label: "Quarterly" },
  { v: 6, label: "Semi-Annual" },
  { v: 12, label: "Annual" },
]
const cycleName = (n) => CYCLES.find(c => c.v === Number(n))?.label ?? "Monthly"

const emptyPlan = { name: "", speed_mbps: "", monthly_price: "", description: "", is_active: true }
const emptySub = {
  client_id: "", plan_id: "", quantity: 1, billing_cycle_months: 1, first_bill_month: "", custom_rate: "", installation_date: "", due_day: 5,
  service_address: "", contact_no: "", pppoe_username: "", onu_serial: "",
  status: "Active", remarks: ""
}
const emptyPay = { amount: "", payment_date: "", method: "Cash", reference_no: "" }
const emptyAdj = { itemQty: {}, other_charges: "", other_charges_note: "", discount: "", remarks: "" }

const monthNow = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}
const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
const fmt = (n) => `₱${Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fmtDay = (d) => d ? new Date(String(d).split("T")[0] + "T00:00:00").toLocaleDateString("en-PH") : "—"
const invNo = (n) => `INV-${String(n).padStart(6, "0")}`

// invoice line-item helpers (one invoice per client, one line per plan)
const itemAmt = (it) => (Number(it.monthly_rate) || 0) * (it.quantity ?? 1) * (it.cycle_months ?? 1)
const itemLabel = (it) =>
  `${it.plan_name}${it.speed_mbps ? ` · ${it.speed_mbps} Mbps` : ""}${it.quantity > 1 ? ` × ${it.quantity}` : ""}`
const accNos = (i) =>
  [...new Set((i.internet_invoice_items ?? []).map(x => x.internet_subscribers?.account_no).filter(Boolean))].join(", ")

// ─── SEARCHABLE DROPDOWN ──────────────────────────────────────────────────────
function SearchSelect({ options, value, onChange, placeholder, error }) {
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const selected = options.find(o => String(o.value) === String(value))

  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener("mousedown", h)
    return () => document.removeEventListener("mousedown", h)
  }, [])

  const filtered = options.filter(o => o.label.toLowerCase().includes(query.toLowerCase())).slice(0, 8)

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <div style={{
        display: "flex", alignItems: "center",
        border: `1px solid ${error ? "#ef4444" : open ? "#b30000" : "#e5e7eb"}`,
        borderRadius: 8, background: open ? "white" : "#f9fafb",
        boxShadow: open ? "0 0 0 2px rgba(179,0,0,0.15)" : "none", overflow: "hidden"
      }}>
        <input
          type="text"
          placeholder={selected ? "" : placeholder}
          value={open ? query : (selected ? selected.label : query)}
          onFocus={() => { setOpen(true); setQuery("") }}
          onChange={e => { setQuery(e.target.value); setOpen(true) }}
          style={{ flex: 1, padding: "9px 12px", border: "none", outline: "none", fontSize: 13, background: "transparent", fontFamily: "Segoe UI" }}
        />
        {selected && (
          <button onMouseDown={() => { onChange(""); setQuery("") }}
            style={{ padding: "0 8px", border: "none", background: "none", cursor: "pointer", color: "#9ca3af", fontSize: 16 }}>×</button>
        )}
        <span style={{ padding: "0 10px", color: "#9ca3af", fontSize: 10 }}>{open ? "▲" : "▼"}</span>
      </div>
      {open && (
        <div style={{
          position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, background: "white",
          border: "1px solid #e5e7eb", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
          zIndex: 9999, maxHeight: 240, overflowY: "auto"
        }}>
          {filtered.length === 0
            ? <div style={{ padding: "12px 16px", color: "#9ca3af", fontSize: 13, textAlign: "center" }}>No results</div>
            : filtered.map(opt => (
              <div key={opt.value} onMouseDown={() => { onChange(opt.value); setQuery(""); setOpen(false) }}
                style={{
                  padding: "9px 14px", cursor: "pointer", fontSize: 13, borderBottom: "1px solid #f9fafb",
                  display: "flex", justifyContent: "space-between", alignItems: "center",
                  background: String(opt.value) === String(value) ? "#fef2f2" : "white",
                  color: String(opt.value) === String(value) ? "#b30000" : "#111827"
                }}
                onMouseEnter={e => { if (String(opt.value) !== String(value)) e.currentTarget.style.background = "#f9fafb" }}
                onMouseLeave={e => { if (String(opt.value) !== String(value)) e.currentTarget.style.background = "white" }}
              >
                <span>{opt.label}</span>
                <span style={{ fontSize: 11, color: "#9ca3af" }}>{opt.sub || ""}</span>
              </div>
            ))
          }
        </div>
      )}
    </div>
  )
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────
export default function InternetBilling() {
  const [tab, setTab] = useState("invoices")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)

  const [plans, setPlans] = useState([])
  const [subs, setSubs] = useState([])
  const [invoices, setInvoices] = useState([])
  const [clients, setClients] = useState([])

  // invoice filters
  const [month, setMonth] = useState(monthNow())
  const [invStatus, setInvStatus] = useState("all")
  const [search, setSearch] = useState("")
  const [subSearch, setSubSearch] = useState("")

  // modals
  const [planModal, setPlanModal] = useState(false)
  const [planForm, setPlanForm] = useState(emptyPlan)
  const [planEditId, setPlanEditId] = useState(null)

  const [subModal, setSubModal] = useState(false)
  const [subForm, setSubForm] = useState(emptySub)
  const [subEditId, setSubEditId] = useState(null)
  const [subErrors, setSubErrors] = useState({})

  const [selected, setSelected] = useState(null)       // invoice
  const [payments, setPayments] = useState([])
  const [payForm, setPayForm] = useState(emptyPay)
  const [adj, setAdj] = useState(emptyAdj)

  const hasFetched = useRef(false)
  useEffect(() => {
    if (hasFetched.current) return
    hasFetched.current = true
    fetchAll()
  }, [])

  // ESC closes the top-most modal
  useEffect(() => {
    const h = (e) => {
      if (e.key !== "Escape") return
      if (planModal) return setPlanModal(false)
      if (subModal) return setSubModal(false)
      if (selected) return setSelected(null)
    }
    document.addEventListener("keydown", h)
    return () => document.removeEventListener("keydown", h)
  }, [planModal, subModal, selected])

  const showToast = (msg, type = "success") => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 4000)
  }

  // ─── FETCH ───────────────────────────────────────────────────────────────
  const fetchInvoices = async () => {
    const { data, error } = await supabase
      .from("internet_invoices")
      .select("*, clients(id, full_name), internet_invoice_items(*, internet_subscribers(id, account_no, service_address, contact_no, pppoe_username))")
      .order("invoice_no", { ascending: false })
    if (error) { showToast("Load invoices failed: " + error.message, "error"); return [] }
    // keep line items in a stable order
    const list = (data ?? []).map(inv => ({
      ...inv,
      internet_invoice_items: [...(inv.internet_invoice_items ?? [])].sort((a, b) => a.id - b.id),
    }))
    setInvoices(list)
    return list
  }

  const fetchAll = async () => {
    setLoading(true)
    const [pRes, sRes, cRes] = await Promise.all([
      supabase.from("internet_plans").select("*").order("monthly_price"),
      supabase.from("internet_subscribers").select("*, clients(id, full_name), internet_plans(id, name, speed_mbps, monthly_price)").order("account_no"),
      supabase.from("clients").select("id, full_name").order("full_name"),
    ])
    if (!pRes.error) setPlans(pRes.data ?? [])
    if (!sRes.error) setSubs(sRes.data ?? [])
    if (!cRes.error) setClients(cRes.data ?? [])
    await fetchInvoices()
    setLoading(false)
  }

  const fetchSubs = async () => {
    const { data } = await supabase.from("internet_subscribers")
      .select("*, clients(id, full_name), internet_plans(id, name, speed_mbps, monthly_price)").order("account_no")
    setSubs(data ?? [])
  }

  const fetchPayments = async (invoiceId) => {
    const { data } = await supabase.from("internet_payments").select("*")
      .eq("invoice_id", invoiceId)
      .order("payment_date", { ascending: true }).order("id", { ascending: true })
    setPayments(data ?? [])
    return data ?? []
  }

  // ─── PLANS ───────────────────────────────────────────────────────────────
  const openPlan = (p = null) => {
    setPlanEditId(p?.id ?? null)
    setPlanForm(p ? {
      name: p.name ?? "", speed_mbps: p.speed_mbps ?? "", monthly_price: p.monthly_price ?? "",
      description: p.description ?? "", is_active: p.is_active ?? true,
    } : emptyPlan)
    setPlanModal(true)
  }

  const savePlan = async () => {
    if (!planForm.name.trim() || planForm.monthly_price === "") {
      showToast("Plan name and monthly price are required.", "error"); return
    }
    setBusy(true)
    const payload = {
      name: planForm.name.trim(),
      speed_mbps: planForm.speed_mbps !== "" ? Number(planForm.speed_mbps) : null,
      monthly_price: Number(planForm.monthly_price),
      description: planForm.description || null,
      is_active: !!planForm.is_active,
    }
    const { error } = planEditId
      ? await supabase.from("internet_plans").update(payload).eq("id", planEditId)
      : await supabase.from("internet_plans").insert([payload])
    setBusy(false)
    if (error) { showToast("Error: " + error.message, "error"); return }
    showToast(planEditId ? "Plan updated." : "Plan added.")
    setPlanModal(false)
    fetchAll()
  }

  const deletePlan = async (p) => {
    if (!window.confirm(`Delete plan "${p.name}"?`)) return
    const { error } = await supabase.from("internet_plans").delete().eq("id", p.id)
    if (error) showToast("Cannot delete (plan is in use?): " + error.message, "error")
    else { showToast("Plan deleted."); fetchAll() }
  }

  // ─── SUBSCRIBERS ─────────────────────────────────────────────────────────
  const openSub = (s = null) => {
    setSubEditId(s?.id ?? null)
    setSubErrors({})
    setSubForm(s ? {
      client_id: s.client_id ?? "", plan_id: s.plan_id ?? "", quantity: s.quantity ?? 1, billing_cycle_months: s.billing_cycle_months ?? 1,
      first_bill_month: s.first_bill_month ? String(s.first_bill_month).slice(0, 7) : "",
      custom_rate: s.custom_rate ?? "",
      installation_date: s.installation_date ? String(s.installation_date).split("T")[0] : "",
      due_day: s.due_day ?? 5, service_address: s.service_address ?? "", contact_no: s.contact_no ?? "",
      pppoe_username: s.pppoe_username ?? "", onu_serial: s.onu_serial ?? "",
      status: s.status ?? "Active", remarks: s.remarks ?? "",
    } : emptySub)
    setSubModal(true)
  }

  const saveSub = async () => {
    const e = {}
    if (!subForm.client_id) e.client_id = "Client is required"
    if (!subForm.plan_id) e.plan_id = "Plan is required"
    const dd = Number(subForm.due_day)
    if (!(dd >= 1 && dd <= 28)) e.due_day = "Use a day from 1 to 28"
    if (!(Number(subForm.quantity) >= 1)) e.quantity = "Quantity must be at least 1"
    if (Object.keys(e).length) { setSubErrors(e); return }
    setBusy(true)
    const payload = {
      client_id: Number(subForm.client_id),
      plan_id: Number(subForm.plan_id),
      quantity: Math.max(1, Math.floor(Number(subForm.quantity) || 1)),
      billing_cycle_months: Number(subForm.billing_cycle_months) || 1,
      first_bill_month: Number(subForm.billing_cycle_months) > 1 && subForm.first_bill_month ? `${subForm.first_bill_month}-01` : null,
      custom_rate: subForm.custom_rate !== "" ? Number(subForm.custom_rate) : null,
      installation_date: subForm.installation_date || null,
      due_day: dd,
      service_address: subForm.service_address || null,
      contact_no: subForm.contact_no || null,
      pppoe_username: subForm.pppoe_username || null,
      onu_serial: subForm.onu_serial || null,
      status: subForm.status,
      remarks: subForm.remarks || null,
    }
    const { error } = subEditId
      ? await supabase.from("internet_subscribers").update(payload).eq("id", subEditId)
      : await supabase.from("internet_subscribers").insert([payload])
    setBusy(false)
    if (error) { showToast("Error: " + error.message, "error"); return }
    showToast(subEditId ? "Subscriber updated." : "Subscriber added.")
    setSubModal(false)
    fetchSubs()
  }

  const deleteSub = async (s) => {
    if (!window.confirm(`Delete ${s.clients?.full_name}'s subscription (Account ${s.account_no})? Its lines will be removed from invoices. Invoices left empty and unpaid are deleted too.`)) return
    const { error } = await supabase.from("internet_subscribers").delete().eq("id", s.id)
    if (error) showToast("Delete failed: " + error.message, "error")
    else { showToast("Subscriber deleted."); fetchSubs(); fetchInvoices() }
  }

  // ─── INVOICES ────────────────────────────────────────────────────────────
  const generateInvoices = async () => {
    if (!month) { showToast("Pick a month first.", "error"); return }
    if (!window.confirm(`Generate invoices for ${month}? One invoice is made per client, with a line for each of their plans. Monthly plans are always billed; quarterly / semi-annual / annual plans only if ${month} is the start of their cycle. Plans already invoiced are skipped.`)) return
    setBusy(true)
    const { data, error } = await supabase.rpc("generate_internet_invoices", { p_period: `${month}-01` })
    setBusy(false)
    if (error) { showToast("Generate failed: " + error.message, "error"); return }
    showToast(`${data ?? 0} new invoice(s) generated for ${month}.`)
    fetchInvoices()
  }

  const openInvoice = async (inv) => {
    setSelected(inv)
    setPayForm(emptyPay)
    setAdj({
      itemQty: Object.fromEntries((inv.internet_invoice_items ?? []).map(it => [it.id, it.quantity ?? 1])),
      other_charges: inv.other_charges > 0 ? inv.other_charges : "",
      other_charges_note: inv.other_charges_note ?? "",
      discount: inv.discount > 0 ? inv.discount : "",
      remarks: inv.remarks ?? "",
    })
    await fetchPayments(inv.id)
  }

  const reloadSelected = async (id) => {
    const list = await fetchInvoices()
    const fresh = list.find(i => i.id === id)
    if (fresh) setSelected(fresh)
    await fetchPayments(id)
  }

  const saveAdjustments = async () => {
    for (const it of selected.internet_invoice_items ?? []) {
      const q = Math.max(1, Math.floor(Number(adj.itemQty[it.id]) || 1))
      if (q !== it.quantity) {
        const { error } = await supabase.from("internet_invoice_items").update({ quantity: q }).eq("id", it.id)
        if (error) { showToast("Save failed: " + error.message, "error"); return }
      }
    }
    const { error } = await supabase.from("internet_invoices").update({
      other_charges: adj.other_charges !== "" ? Number(adj.other_charges) : 0,
      other_charges_note: adj.other_charges_note || null,
      discount: adj.discount !== "" ? Number(adj.discount) : 0,
      remarks: adj.remarks || null,
    }).eq("id", selected.id)
    if (error) { showToast("Save failed: " + error.message, "error"); return }
    showToast("Invoice updated.")
    reloadSelected(selected.id)
  }

  const addPayment = async () => {
    if (!(Number(payForm.amount) > 0)) { showToast("Enter a payment amount greater than 0.", "error"); return }
    const { error } = await supabase.from("internet_payments").insert([{
      invoice_id: selected.id,
      amount: Number(payForm.amount),
      ...(payForm.payment_date ? { payment_date: payForm.payment_date } : {}),
      method: payForm.method,
      reference_no: payForm.reference_no || null,
    }])
    if (error) { showToast("Payment failed: " + error.message, "error"); return }
    setPayForm(emptyPay)
    showToast("Payment recorded.")
    reloadSelected(selected.id)
  }

  const deletePayment = async (id) => {
    const { error } = await supabase.from("internet_payments").delete().eq("id", id)
    if (error) { showToast("Delete failed: " + error.message, "error"); return }
    reloadSelected(selected.id)
  }

  const setVoid = async (makeVoid) => {
    const { error } = await supabase.from("internet_invoices")
      .update({ status: makeVoid ? "Void" : "Unpaid" }).eq("id", selected.id)
    if (error) { showToast("Failed: " + error.message, "error"); return }
    showToast(makeVoid ? "Invoice voided." : "Invoice restored.")
    reloadSelected(selected.id)
  }

  const deleteInvoice = async () => {
    if (!window.confirm(`Delete ${invNo(selected.invoice_no)} and its payments? This cannot be undone.`)) return
    const { error } = await supabase.from("internet_invoices").delete().eq("id", selected.id)
    if (error) { showToast("Delete failed: " + error.message, "error"); return }
    showToast("Invoice deleted.")
    setSelected(null)
    fetchInvoices()
  }

  // sum of balances on earlier, unsettled invoices of the same client
  const previousBalanceFor = (inv) =>
    invoices
      .filter(i => i.client_id === inv.client_id
        && i.period_start < inv.period_start
        && i.status !== "Paid" && i.status !== "Void")
      .reduce((s, i) => s + (Number(i.balance) || 0), 0)

  // ─── PRINT / PNG ─────────────────────────────────────────────────────────
  const printInvoice = async () => {
    const w = window.open("", "_blank", "width=900,height=1100")
    const ReactDOMServer = await import("react-dom/server")
    const html = ReactDOMServer.renderToStaticMarkup(
      <InternetInvoicePrintTemplate invoice={selected} payments={payments} previousBalance={previousBalanceFor(selected)} />
    )
    w.document.write(`
      <!DOCTYPE html><html><head>
        <title>${invNo(selected.invoice_no)}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
      </head><body style="margin:0;padding:0;">${html}</body></html>
    `)
    w.document.close()
    w.focus()
    setTimeout(() => { w.print(); w.close() }, 500)
  }

  const saveAsImage = async () => {
    const html2canvas = (await import("html2canvas")).default
    const ReactDOMServer = await import("react-dom/server")

    let logoBase64 = ""
    try {
      const res = await fetch("/Logo2.png")
      const blob = await res.blob()
      logoBase64 = await new Promise((resolve) => {
        const r = new FileReader()
        r.onload = () => resolve(r.result)
        r.readAsDataURL(blob)
      })
    } catch (e) { }

    const html = ReactDOMServer.renderToStaticMarkup(
      <InternetInvoicePrintTemplate invoice={selected} payments={payments}
        previousBalance={previousBalanceFor(selected)} logoSrc={logoBase64} />
    )

    const iframe = document.createElement("iframe")
    iframe.style.cssText = "position:fixed;left:-9999px;top:0;width:900px;height:1200px;border:none;visibility:hidden;"
    document.body.appendChild(iframe)
    iframe.contentDocument.open()
    iframe.contentDocument.write(`
      <!DOCTYPE html><html><head>
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
        <style>* { box-sizing: border-box; margin: 0; padding: 0; }</style>
      </head><body style="background:#fff;">${html}</body></html>
    `)
    iframe.contentDocument.close()
    await new Promise(r => setTimeout(r, 1200))

    const page = iframe.contentDocument.querySelector(".rms-page")
    if (!page) { document.body.removeChild(iframe); return }
    const canvas = await html2canvas(page, {
      scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false,
      windowWidth: 900, windowHeight: page.scrollHeight,
    })
    document.body.removeChild(iframe)

    const link = document.createElement("a")
    link.download = `${invNo(selected.invoice_no)}.png`
    link.href = canvas.toDataURL("image/png")
    link.click()
  }

  // ─── STYLES / DERIVED ────────────────────────────────────────────────────
  const invStyle = (s) => ({
    Unpaid: { bg: "#fee2e2", color: "#b91c1c" },
    Partial: { bg: "#fef9c3", color: "#854d0e" },
    Paid: { bg: "#dcfce7", color: "#15803d" },
    Void: { bg: "#f3f4f6", color: "#6b7280" },
  }[s] || { bg: "#f3f4f6", color: "#374151" })

  const subStyle = (s) => ({
    Active: { bg: "#dcfce7", color: "#15803d" },
    Suspended: { bg: "#fef9c3", color: "#854d0e" },
    Disconnected: { bg: "#fee2e2", color: "#b91c1c" },
  }[s] || { bg: "#f3f4f6", color: "#374151" })

  const isOverdue = (i) => i.status !== "Paid" && i.status !== "Void" && Number(i.balance) > 0 && i.due_date < todayStr()

  const filteredInvoices = invoices.filter(i => {
    const s = search.toLowerCase()
    const name = i.clients?.full_name ?? ""
    const acc = accNos(i)
    const match = !s || name.toLowerCase().includes(s) || acc.toLowerCase().includes(s) || invNo(i.invoice_no).toLowerCase().includes(s)
    const matchMonth = !month || String(i.period_start).startsWith(month)
    const matchStatus = invStatus === "all" || i.status === invStatus
    return match && matchMonth && matchStatus
  })

  const live = filteredInvoices.filter(i => i.status !== "Void")
  const stats = {
    billed: live.reduce((s, i) => s + (Number(i.total_amount) || 0), 0),
    collected: live.reduce((s, i) => s + (Number(i.amount_paid) || 0), 0),
    outstanding: live.reduce((s, i) => s + (Number(i.balance) || 0), 0),
    overdue: live.filter(isOverdue).length,
  }

  const filteredSubs = subs.filter(s => {
    const q = subSearch.toLowerCase()
    return !q || [s.clients?.full_name, String(s.account_no), s.pppoe_username, s.contact_no]
      .some(f => f?.toLowerCase().includes(q))
  })

  const clientOptions = clients.map(c => ({ value: c.id, label: c.full_name }))
  const planOptions = plans.filter(p => p.is_active || String(p.id) === String(subForm.plan_id))
    .map(p => ({ value: p.id, label: p.name, sub: fmt(p.monthly_price) }))

  const formPlan = plans.find(p => String(p.id) === String(subForm.plan_id))
  const effectiveRate = subForm.custom_rate !== "" ? Number(subForm.custom_rate) : Number(formPlan?.monthly_price || 0)
  const subQty = Math.max(1, Math.floor(Number(subForm.quantity) || 1))
  const subCycle = Number(subForm.billing_cycle_months) || 1

  // ─── RENDER ──────────────────────────────────────────────────────────────
  return (
    <DashboardLayout>
      <style>{`
        .q-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:10px}
        .q-header h2{margin:0;font-size:22px;color:#111827}
        .q-controls{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
        .q-search{padding:9px 14px;border:1px solid #ddd;border-radius:8px;outline:none;font-size:13px;width:220px;background:white;font-family:Segoe UI}
        .q-search:focus{border-color:#b30000;box-shadow:0 0 0 2px rgba(179,0,0,0.15)}
        .q-filter{padding:9px 12px;border:1px solid #ddd;border-radius:8px;outline:none;font-size:13px;background:white;cursor:pointer;font-family:Segoe UI}
        .btn-add{padding:9px 16px;background:#b30000;color:white;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer}
        .btn-add:hover:not(:disabled){background:#e00000}
        .btn-add:disabled{opacity:0.6;cursor:not-allowed}
        .tabs{display:flex;gap:6px;margin-bottom:16px;border-bottom:2px solid #f3f4f6}
        .tab{padding:9px 18px;border:none;background:none;font-size:13px;font-weight:700;color:#6b7280;cursor:pointer;border-bottom:3px solid transparent;margin-bottom:-2px}
        .tab.on{color:#b30000;border-bottom-color:#b30000}
        .stats-row{display:flex;gap:12px;margin-bottom:16px;flex-wrap:wrap}
        .stat-card{background:white;border-radius:10px;padding:12px 20px;box-shadow:0 1px 4px rgba(0,0,0,0.06);display:flex;align-items:center;gap:12px}
        .stat-num{font-size:20px;font-weight:700}
        .stat-label{font-size:11px;color:#6b7280;font-weight:600;text-transform:uppercase}
        .table-wrap{background:white;border-radius:12px;overflow:hidden;box-shadow:0 2px 10px rgba(0,0,0,0.05)}
        .table-scroll{min-height:500px;max-height:600px;overflow:auto}
        .table-scroll::-webkit-scrollbar{width:6px;height:6px}
        .table-scroll::-webkit-scrollbar-thumb{background:#e5e7eb;border-radius:3px}
        table{width:100%;border-collapse:collapse}
        thead{background:#111827;position:sticky;top:0;z-index:10}
        th{padding:12px 15px;text-align:left;font-size:11px;font-weight:700;color:#9ca3af;text-transform:uppercase;letter-spacing:0.5px;white-space:nowrap}
        td{padding:12px 15px;font-size:13px;color:#111827;border-bottom:1px solid #f3f4f6}
        tr:last-child td{border-bottom:none}
        tbody tr:hover{background:#fafafa;cursor:pointer}
        .badge{display:inline-block;padding:3px 10px;border-radius:20px;font-size:11px;font-weight:600}
        .dr-chip{display:inline-block;background:#111827;color:white;padding:3px 10px;border-radius:6px;font-size:12px;font-weight:700;font-family:monospace}
        .action-btns{display:flex;gap:6px}
        .btn-edit-sm{padding:5px 10px;background:#dbeafe;border:none;border-radius:6px;font-size:12px;cursor:pointer;color:#1d4ed8}
        .btn-edit-sm:hover{background:#bfdbfe}
        .btn-del-sm{padding:5px 10px;background:#fee2e2;border:none;border-radius:6px;font-size:12px;cursor:pointer;color:#b91c1c}
        .btn-del-sm:hover{background:#fecaca}
        .empty-row td{text-align:center;color:#9ca3af;padding:40px}
        .skeleton{height:14px;background:linear-gradient(90deg,#f0f0f0 25%,#e0e0e0 50%,#f0f0f0 75%);background-size:200% 100%;animation:shimmer 1.2s infinite;border-radius:6px}
        @keyframes shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
        .overlay{position:fixed;inset:0;background:rgba(0,0,0,0.45);display:flex;justify-content:center;align-items:center;z-index:1000;padding:20px}
        .modal{background:white;border-radius:16px;padding:30px;width:700px;max-width:95vw;box-shadow:0 20px 50px rgba(0,0,0,0.2);max-height:92vh;overflow-y:auto;animation:popIn 0.2s ease}
        @keyframes popIn{from{opacity:0;transform:scale(0.95)}to{opacity:1;transform:scale(1)}}
        .modal h3{margin:0 0 4px;font-size:18px;color:#111827}
        .modal-sub{font-size:12px;color:#9ca3af;margin-bottom:20px}
        .form-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
        .form-full{grid-column:1/-1}
        .form-group{display:flex;flex-direction:column;gap:5px}
        .form-group label{font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:0.4px}
        .form-input{padding:9px 12px;border:1px solid #e5e7eb;border-radius:8px;font-size:13px;outline:none;font-family:Segoe UI;background:#f9fafb;color:#111827}
        .form-input:focus{border-color:#b30000;box-shadow:0 0 0 2px rgba(179,0,0,0.15);background:white}
        textarea.form-input{resize:vertical;min-height:55px}
        .error-msg{font-size:11px;color:#ef4444}
        .hint{font-size:11px;color:#9ca3af}
        .rate-preview{display:inline-flex;gap:8px;align-items:center;background:#f0fdf4;border:1px solid #bbf7d0;padding:8px 14px;border-radius:8px;font-size:13px;color:#15803d;font-weight:700}
        .modal-footer{display:flex;justify-content:flex-end;gap:10px;margin-top:22px;align-items:center;flex-wrap:wrap}
        .esc-hint{font-size:11px;color:#9ca3af;display:flex;align-items:center;gap:5px;margin-right:auto}
        .esc-key{display:inline-block;padding:2px 7px;border:1px solid #d1d5db;border-radius:4px;font-size:10px;font-family:monospace;background:#f9fafb;color:#6b7280;box-shadow:0 1px 0 #d1d5db;line-height:1.6}
        .btn-cancel{padding:9px 18px;background:#f3f4f6;color:#374151;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer}
        .btn-cancel:hover{background:#e5e7eb}
        .btn-save{padding:9px 24px;background:#b30000;color:white;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer}
        .btn-save:disabled{opacity:0.6;cursor:not-allowed}
        .btn-save:not(:disabled):hover{background:#e00000}
        .btn-print{padding:9px 18px;background:#111827;color:white;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer}
        .btn-print:hover{background:#374151}
        .btn-confirm-del{padding:9px 20px;background:#ef4444;color:white;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer}
        .btn-confirm-del:hover{background:#dc2626}
        .btn-remove-line{padding:5px 8px;background:#fee2e2;border:none;border-radius:6px;cursor:pointer;color:#b91c1c;font-size:14px;line-height:1}
        .btn-remove-line:hover{background:#fecaca}
        .btn-add-line{padding:7px 14px;background:#f0fdf4;border:1px dashed #86efac;border-radius:8px;color:#15803d;font-size:13px;font-weight:600;cursor:pointer;width:100%;margin-top:10px}
        .btn-add-line:hover{background:#dcfce7}
        .detail-section-title{font-size:10px;font-weight:800;color:#b30000;text-transform:uppercase;letter-spacing:1px;margin:18px 0 8px}
        .detail-row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid #f9fafb;font-size:13px}
        .detail-row:last-child{border-bottom:none}
        .detail-label{color:#6b7280;font-weight:600}
        .detail-val{color:#111827;font-weight:500;text-align:right}
        .detail-totals{border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;margin-top:12px}
        .detail-total-row{display:flex;justify-content:space-between;align-items:center;padding:9px 16px;border-bottom:1px solid #f3f4f6;font-size:13px}
        .detail-total-row:last-child{border-bottom:none}
        .detail-total-row.grand{background:#111827;color:white;font-weight:800;font-size:15px}
        .detail-total-row.dp{background:#fefce8;color:#854d0e;font-weight:600}
        .detail-total-row.extra{background:#f5f3ff;color:#6d28d9;font-weight:600}
        .detail-total-row.discount{background:#f0fdf4;color:#15803d;font-weight:600}
        .detail-total-row.balance{background:#f0fdf4;color:#15803d;font-weight:700;font-size:14px}
        .detail-total-row.prev{background:#fef2f2;color:#b91c1c;font-weight:700}
        .adj-box{background:#f5f3ff;border:1px solid #ddd6fe;border-radius:10px;padding:14px 16px}
        .pay-box{background:#fefce8;border:1px solid #fde68a;border-radius:10px;padding:14px 16px}
        .pay-form{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
        .toast{position:fixed;bottom:24px;right:24px;padding:12px 20px;border-radius:10px;font-size:14px;font-weight:500;color:white;z-index:9999;animation:slideUp 0.3s ease;box-shadow:0 4px 20px rgba(0,0,0,0.15)}
        .toast-success{background:#16a34a}
        .toast-error{background:#dc2626}
        @keyframes slideUp{from{transform:translateY(20px);opacity:0}to{transform:translateY(0);opacity:1}}
      `}</style>

      {/* HEADER */}
      <div className="q-header">
        <h2>🌐 Internet Billing</h2>
        <div className="q-controls">
          {tab === "invoices" && (
            <>
              <input className="q-search" placeholder="🔍 Search name, account, INV#..." value={search} onChange={e => setSearch(e.target.value)} />
              <input type="month" className="q-filter" value={month} onChange={e => setMonth(e.target.value)} title="Billing month (clear to show all)" />
              <select className="q-filter" value={invStatus} onChange={e => setInvStatus(e.target.value)}>
                <option value="all">All Status</option>
                {INV_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <button className="btn-add" onClick={generateInvoices} disabled={busy}>⚙️ Generate Invoices</button>
            </>
          )}
          {tab === "subscribers" && (
            <>
              <input className="q-search" placeholder="🔍 Search name, account, username..." value={subSearch} onChange={e => setSubSearch(e.target.value)} />
              <button className="btn-add" onClick={() => openSub()}>+ Add Subscriber</button>
            </>
          )}
          {tab === "plans" && <button className="btn-add" onClick={() => openPlan()}>+ Add Plan</button>}
        </div>
      </div>

      <div className="tabs">
        {[["invoices", "🧾 Invoices"], ["subscribers", "👥 Subscribers"], ["plans", "📶 Plans"]].map(([k, label]) => (
          <button key={k} className={`tab${tab === k ? " on" : ""}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {/* ── INVOICES TAB ── */}
      {tab === "invoices" && (
        <>
          <div className="stats-row">
            {[
              { icon: "💰", label: "Billed", value: fmt(stats.billed), color: "#111827" },
              { icon: "✅", label: "Collected", value: fmt(stats.collected), color: "#15803d" },
              { icon: "⏳", label: "Outstanding", value: fmt(stats.outstanding), color: "#b91c1c" },
              { icon: "⚠️", label: "Overdue", value: stats.overdue, color: "#854d0e" },
            ].map(s => (
              <div className="stat-card" key={s.label}>
                <span style={{ fontSize: 24 }}>{s.icon}</span>
                <div><div className="stat-num" style={{ color: s.color }}>{s.value}</div><div className="stat-label">{s.label}</div></div>
              </div>
            ))}
          </div>

          <div className="table-wrap">
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Invoice</th><th>Acct</th><th>Client</th><th>Plans</th><th>Period</th>
                    <th>Due</th><th style={{ textAlign: "right" }}>Amount</th>
                    <th style={{ textAlign: "right" }}>Balance</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    [...Array(4)].map((_, i) => (
                      <tr key={i}>{[...Array(9)].map((_, j) => <td key={j}><div className="skeleton" style={{ width: "80%" }} /></td>)}</tr>
                    ))
                  ) : filteredInvoices.length === 0 ? (
                    <tr className="empty-row"><td colSpan={9}>No invoices found. Pick a month and click “Generate Invoices”.</td></tr>
                  ) : filteredInvoices.map(i => {
                    const st = invStyle(i.status)
                    const sameMonth = String(i.period_end).slice(0, 7) === String(i.period_start).slice(0, 7)
                    return (
                      <tr key={i.id} onClick={() => openInvoice(i)}>
                        <td><span className="dr-chip">{invNo(i.invoice_no)}</span></td>
                        <td style={{ color: "#6b7280", fontFamily: "monospace" }}>{accNos(i)}</td>
                        <td><strong>{i.clients?.full_name || "—"}</strong></td>
                        <td style={{ fontSize: 12, color: "#6b7280" }}>
                          {(i.internet_invoice_items ?? []).map(it => <div key={it.id}>{itemLabel(it)}</div>)}
                        </td>
                        <td style={{ fontSize: 12, color: "#6b7280" }}>
                          {String(i.period_start).slice(0, 7)}{!sameMonth ? ` → ${String(i.period_end).slice(0, 7)}` : ""}
                        </td>
                        <td style={{ fontSize: 12, color: isOverdue(i) ? "#b91c1c" : "#6b7280", fontWeight: isOverdue(i) ? 700 : 400 }}>
                          {fmtDay(i.due_date)}{isOverdue(i) ? " ⚠" : ""}
                        </td>
                        <td style={{ textAlign: "right" }}>{fmt(i.total_amount)}</td>
                        <td style={{ textAlign: "right", fontWeight: 700, color: Number(i.balance) > 0 && i.status !== "Void" ? "#b91c1c" : "#15803d" }}>
                          {i.status === "Void" ? "—" : fmt(i.balance)}
                        </td>
                        <td><span className="badge" style={{ background: st.bg, color: st.color }}>{i.status}</span></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ── SUBSCRIBERS TAB ── */}
      {tab === "subscribers" && (
        <div className="table-wrap">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Acct</th><th>Subscriber</th><th>Plan</th><th style={{ textAlign: "right" }}>Monthly Rate</th>
                  <th>Due Day</th><th>Username</th><th>Status</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [...Array(4)].map((_, i) => (
                    <tr key={i}>{[...Array(8)].map((_, j) => <td key={j}><div className="skeleton" style={{ width: "80%" }} /></td>)}</tr>
                  ))
                ) : filteredSubs.length === 0 ? (
                  <tr className="empty-row"><td colSpan={8}>No subscribers yet.</td></tr>
                ) : filteredSubs.map(s => {
                  const st = subStyle(s.status)
                  const rate = s.custom_rate ?? s.internet_plans?.monthly_price
                  const qty = s.quantity ?? 1
                  const cyc = s.billing_cycle_months ?? 1
                  return (
                    <tr key={s.id} onClick={() => openSub(s)}>
                      <td style={{ fontFamily: "monospace", color: "#6b7280" }}>{s.account_no}</td>
                      <td>
                        <strong>{s.clients?.full_name || "—"}</strong>
                        {s.contact_no && <div style={{ fontSize: 11, color: "#9ca3af" }}>{s.contact_no}</div>}
                      </td>
                      <td style={{ fontSize: 12 }}>{s.internet_plans?.name}{s.internet_plans?.speed_mbps ? ` · ${s.internet_plans.speed_mbps} Mbps` : ""}</td>
                      <td style={{ textAlign: "right" }}>
                        {fmt(Number(rate || 0) * qty * cyc)}
                        <span style={{ marginLeft: 6, fontSize: 10, color: cyc > 1 ? "#1d4ed8" : "#9ca3af", fontWeight: 700 }}>/ {cycleName(cyc)}</span>
                        {qty > 1 && <span style={{ marginLeft: 6, fontSize: 10, color: "#6b7280", fontWeight: 700 }}>{qty} × {fmt(rate)}</span>}
                        {s.custom_rate != null && <span style={{ marginLeft: 6, fontSize: 10, color: "#6d28d9", fontWeight: 700 }}>CUSTOM</span>}
                      </td>
                      <td>{s.due_day}</td>
                      <td style={{ fontFamily: "monospace", fontSize: 12, color: "#6b7280" }}>{s.pppoe_username || "—"}</td>
                      <td><span className="badge" style={{ background: st.bg, color: st.color }}>{s.status}</span></td>
                      <td onClick={e => e.stopPropagation()}>
                        <div className="action-btns">
                          <button className="btn-edit-sm" onClick={() => openSub(s)}>✏️</button>
                          <button className="btn-del-sm" onClick={() => deleteSub(s)}>🗑</button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── PLANS TAB ── */}
      {tab === "plans" && (
        <div className="table-wrap">
          <div className="table-scroll" style={{ minHeight: 300 }}>
            <table>
              <thead>
                <tr><th>Plan</th><th>Speed</th><th style={{ textAlign: "right" }}>Monthly Price</th><th>Subscribers</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {plans.length === 0 ? (
                  <tr className="empty-row"><td colSpan={6}>No plans yet. Add your first plan.</td></tr>
                ) : plans.map(p => (
                  <tr key={p.id} onClick={() => openPlan(p)}>
                    <td>
                      <strong>{p.name}</strong>
                      {p.description && <div style={{ fontSize: 11, color: "#9ca3af" }}>{p.description}</div>}
                    </td>
                    <td>{p.speed_mbps ? `${p.speed_mbps} Mbps` : "—"}</td>
                    <td style={{ textAlign: "right", fontWeight: 700 }}>{fmt(p.monthly_price)}</td>
                    <td>{subs.filter(s => s.plan_id === p.id).length}</td>
                    <td>
                      <span className="badge" style={p.is_active ? { background: "#dcfce7", color: "#15803d" } : { background: "#f3f4f6", color: "#6b7280" }}>
                        {p.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td onClick={e => e.stopPropagation()}>
                      <div className="action-btns">
                        <button className="btn-edit-sm" onClick={() => openPlan(p)}>✏️</button>
                        <button className="btn-del-sm" onClick={() => deletePlan(p)}>🗑</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── PLAN MODAL ── */}
      {planModal && (
        <div className="overlay">
          <div className="modal" style={{ width: 520 }}>
            <h3>{planEditId ? "✏️ Edit Plan" : "➕ New Plan"}</h3>
            <div className="modal-sub">Internet plan offered to subscribers</div>
            <div className="form-grid">
              <div className="form-group form-full">
                <label>Plan Name *</label>
                <input className="form-input" placeholder="e.g. Fiber 50" value={planForm.name}
                  onChange={e => setPlanForm(f => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="form-group">
                <label>Speed (Mbps)</label>
                <input type="number" min="0" className="form-input" value={planForm.speed_mbps}
                  onChange={e => setPlanForm(f => ({ ...f, speed_mbps: e.target.value }))} />
              </div>
              <div className="form-group">
                <label>Monthly Price (₱) *</label>
                <input type="number" min="0" className="form-input" value={planForm.monthly_price}
                  onChange={e => setPlanForm(f => ({ ...f, monthly_price: e.target.value }))} />
              </div>
              <div className="form-group form-full">
                <label>Description</label>
                <textarea className="form-input" value={planForm.description}
                  onChange={e => setPlanForm(f => ({ ...f, description: e.target.value }))} />
              </div>
              <div className="form-group form-full">
                <label style={{ display: "flex", alignItems: "center", gap: 8, textTransform: "none", fontSize: 13 }}>
                  <input type="checkbox" checked={planForm.is_active}
                    onChange={e => setPlanForm(f => ({ ...f, is_active: e.target.checked }))} />
                  Available for new subscribers
                </label>
              </div>
            </div>
            <div className="modal-footer">
              <span className="esc-hint"><span className="esc-key">Esc</span> to close</span>
              <button className="btn-cancel" onClick={() => setPlanModal(false)}>Cancel</button>
              <button className="btn-save" onClick={savePlan} disabled={busy}>{busy ? "Saving..." : "Save Plan"}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── SUBSCRIBER MODAL ── */}
      {subModal && (
        <div className="overlay">
          <div className="modal">
            <h3>{subEditId ? "✏️ Edit Subscriber" : "➕ New Subscriber"}</h3>
            <div className="modal-sub">Account and service details. A client can have several plans — they are billed on one invoice.</div>

            <div className="form-grid">
              <div className="form-group">
                <label>Client *</label>
                <SearchSelect options={clientOptions} value={subForm.client_id}
                  onChange={v => setSubForm(f => ({ ...f, client_id: v }))} placeholder="Search client..." error={subErrors.client_id} />
                {subErrors.client_id && <div className="error-msg">{subErrors.client_id}</div>}
              </div>
              <div className="form-group">
                <label>Plan *</label>
                <SearchSelect options={planOptions} value={subForm.plan_id}
                  onChange={v => setSubForm(f => ({ ...f, plan_id: v }))} placeholder="Select plan..." error={subErrors.plan_id} />
                {subErrors.plan_id && <div className="error-msg">{subErrors.plan_id}</div>}
              </div>
              <div className="form-group">
                <label>Custom Monthly Rate (₱)</label>
                <input type="number" min="0" className="form-input" placeholder="Leave blank to use plan price"
                  value={subForm.custom_rate} onChange={e => setSubForm(f => ({ ...f, custom_rate: e.target.value }))} />
              </div>
              <div className="form-group">
                <label>Quantity (no. of connections)</label>
                <input type="number" min="1" step="1" className="form-input" value={subForm.quantity}
                  onChange={e => setSubForm(f => ({ ...f, quantity: e.target.value }))} />
                {subErrors.quantity && <div className="error-msg">{subErrors.quantity}</div>}
                <span className="hint">Use 2 if the same plan is billed twice on one account.</span>
              </div>
              <div className="form-group">
                {formPlan && (
                  <span className="rate-preview">
                    {cycleName(subCycle)} bill: {fmt(effectiveRate * subQty * subCycle)}
                    {(subQty > 1 || subCycle > 1) ? ` (${subQty} × ${fmt(effectiveRate)}${subCycle > 1 ? ` × ${subCycle} mo` : ""})` : ""}
                  </span>
                )}
              </div>
              <div className="form-group">
                <label>Installation Date</label>
                <input type="date" className="form-input" value={subForm.installation_date}
                  onChange={e => setSubForm(f => ({ ...f, installation_date: e.target.value }))} />
              </div>
              <div className="form-group">
                <label>Due Day of Month (1–28)</label>
                <input type="number" min="1" max="28" className="form-input" value={subForm.due_day}
                  onChange={e => setSubForm(f => ({ ...f, due_day: e.target.value }))} />
                {subErrors.due_day && <div className="error-msg">{subErrors.due_day}</div>}
              </div>
              <div className="form-group">
                <label>Contact No.</label>
                <input className="form-input" value={subForm.contact_no}
                  onChange={e => setSubForm(f => ({ ...f, contact_no: e.target.value }))} />
              </div>
              <div className="form-group">
                <label>Status</label>
                <select className="form-input" value={subForm.status}
                  onChange={e => setSubForm(f => ({ ...f, status: e.target.value }))}>
                  {SUB_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
                <span className="hint">Only Active subscribers get monthly invoices.</span>
              </div>
              <div className="form-group">
                <label>Billing Cycle</label>
                <select className="form-input" value={subForm.billing_cycle_months}
                  onChange={e => setSubForm(f => ({ ...f, billing_cycle_months: Number(e.target.value) }))}>
                  {CYCLES.map(c => <option key={c.v} value={c.v}>{c.label}</option>)}
                </select>
                <span className="hint">How often this subscriber pays.</span>
              </div>
              <div className="form-group">
                {subCycle > 1 && (
                  <>
                    <label>First Billing Month</label>
                    <input type="month" className="form-input" value={subForm.first_bill_month}
                      onChange={e => setSubForm(f => ({ ...f, first_bill_month: e.target.value }))} />
                    <span className="hint">Invoices repeat every {subCycle} months from here. Blank = installation date.</span>
                  </>
                )}
              </div>
              <div className="form-group form-full">
                <label>Service Address</label>
                <input className="form-input" value={subForm.service_address}
                  onChange={e => setSubForm(f => ({ ...f, service_address: e.target.value }))} />
              </div>
              <div className="form-group">
                <label>PPPoE / Username</label>
                <input className="form-input" value={subForm.pppoe_username}
                  onChange={e => setSubForm(f => ({ ...f, pppoe_username: e.target.value }))} />
              </div>
              <div className="form-group">
                <label>ONU / Router Serial</label>
                <input className="form-input" value={subForm.onu_serial}
                  onChange={e => setSubForm(f => ({ ...f, onu_serial: e.target.value }))} />
              </div>
              <div className="form-group form-full">
                <label>Remarks</label>
                <textarea className="form-input" value={subForm.remarks}
                  onChange={e => setSubForm(f => ({ ...f, remarks: e.target.value }))} />
              </div>
            </div>

            <div className="modal-footer">
              <span className="esc-hint"><span className="esc-key">Esc</span> to close</span>
              <button className="btn-cancel" onClick={() => setSubModal(false)}>Cancel</button>
              <button className="btn-save" onClick={saveSub} disabled={busy}>{busy ? "Saving..." : subEditId ? "Save Changes" : "Add Subscriber"}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── INVOICE DETAIL MODAL ── */}
      {selected && (() => {
        const st = invStyle(selected.status)
        const items = selected.internet_invoice_items ?? []
        const prevBal = previousBalanceFor(selected)
        const isVoid = selected.status === "Void"
        return (
          <div className="overlay">
            <div className="modal">
              <h3>🧾 {invNo(selected.invoice_no)}</h3>
              <div className="modal-sub">{selected.clients?.full_name} · Account {accNos(selected) || "—"}</div>

              <div className="detail-row"><span className="detail-label">Status</span>
                <span className="detail-val"><span className="badge" style={{ background: st.bg, color: st.color }}>{selected.status}</span>
                  {isOverdue(selected) && <span style={{ marginLeft: 8, color: "#b91c1c", fontWeight: 700, fontSize: 11 }}>OVERDUE</span>}
                </span>
              </div>
              <div className="detail-row"><span className="detail-label">Period</span>
                <span className="detail-val">{fmtDay(selected.period_start)} – {fmtDay(selected.period_end)}</span></div>
              <div className="detail-row"><span className="detail-label">Due Date</span>
                <span className="detail-val">{fmtDay(selected.due_date)}</span></div>

              {/* plans on this invoice */}
              <div className="detail-section-title">📶 Plans on this invoice</div>
              {items.length === 0 ? (
                <div style={{ fontSize: 12, color: "#9ca3af" }}>No plan lines on this invoice.</div>
              ) : items.map(it => (
                <div className="detail-row" key={it.id}>
                  <span className="detail-label">
                    {it.plan_name}{it.speed_mbps ? ` · ${it.speed_mbps} Mbps` : ""}
                    <div style={{ fontSize: 11, fontWeight: 400, color: "#9ca3af" }}>
                      Acct {it.internet_subscribers?.account_no ?? "—"} · {cycleName(it.cycle_months)} · {fmtDay(it.period_start)} – {fmtDay(it.period_end)}
                    </div>
                  </span>
                  <span className="detail-val" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 11, color: "#6b7280" }}>Qty</span>
                    <input type="number" min="1" step="1" className="form-input" style={{ width: 64, padding: "4px 8px", background: "white" }}
                      value={adj.itemQty[it.id] ?? it.quantity}
                      onChange={e => setAdj(a => ({ ...a, itemQty: { ...a.itemQty, [it.id]: e.target.value } }))} />
                    <strong>{fmt(itemAmt(it))}</strong>
                  </span>
                </div>
              ))}

              {/* charges */}
              <div className="detail-section-title">Charges & Adjustments</div>
              <div className="adj-box">
                <div className="form-grid">
                  <div className="form-group">
                    <label>Other Charges (₱)</label>
                    <input type="number" min="0" className="form-input" placeholder="0.00" style={{ background: "white" }}
                      value={adj.other_charges} onChange={e => setAdj(a => ({ ...a, other_charges: e.target.value }))} />
                  </div>
                  <div className="form-group">
                    <label>Charge Note</label>
                    <input className="form-input" placeholder="e.g. Reconnection fee" style={{ background: "white" }}
                      value={adj.other_charges_note} onChange={e => setAdj(a => ({ ...a, other_charges_note: e.target.value }))} />
                  </div>
                  <div className="form-group">
                    <label>Discount (₱)</label>
                    <input type="number" min="0" className="form-input" placeholder="0.00" style={{ background: "white" }}
                      value={adj.discount} onChange={e => setAdj(a => ({ ...a, discount: e.target.value }))} />
                  </div>
                  <div className="form-group">
                    <label>Remarks</label>
                    <input className="form-input" style={{ background: "white" }}
                      value={adj.remarks} onChange={e => setAdj(a => ({ ...a, remarks: e.target.value }))} />
                  </div>
                </div>
                <button className="btn-add-line" style={{ background: "white", borderColor: "#c4b5fd", color: "#6d28d9" }} onClick={saveAdjustments}>
                  Save Adjustments
                </button>
              </div>

              {/* payments */}
              <div className="detail-section-title">💳 Payments</div>
              <div className="pay-box">
                {payments.length === 0 ? (
                  <div style={{ fontSize: 12, color: "#a16207" }}>No payments recorded yet.</div>
                ) : payments.map(p => (
                  <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", fontSize: 13, color: "#854d0e", fontWeight: 600 }}>
                    <span>{fmtDay(p.payment_date)} · {p.method}{p.reference_no ? ` · ${p.reference_no}` : ""}</span>
                    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {fmt(p.amount)}
                      <button className="btn-remove-line" onClick={() => deletePayment(p.id)}>✕</button>
                    </span>
                  </div>
                ))}
                {!isVoid && (
                  <>
                    <div className="pay-form">
                      <input type="number" min="0" className="form-input" placeholder="Amount ₱" style={{ background: "white" }}
                        value={payForm.amount} onChange={e => setPayForm(f => ({ ...f, amount: e.target.value }))} />
                      <input type="date" className="form-input" style={{ background: "white" }}
                        value={payForm.payment_date} onChange={e => setPayForm(f => ({ ...f, payment_date: e.target.value }))} />
                      <select className="form-input" style={{ background: "white" }}
                        value={payForm.method} onChange={e => setPayForm(f => ({ ...f, method: e.target.value }))}>
                        {PAY_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                      </select>
                      <input className="form-input" placeholder="Reference no." style={{ background: "white" }}
                        value={payForm.reference_no} onChange={e => setPayForm(f => ({ ...f, reference_no: e.target.value }))} />
                    </div>
                    <button className="btn-add-line" onClick={addPayment}>+ Record Payment</button>
                  </>
                )}
              </div>

              {/* totals */}
              <div className="detail-totals">
                {items.map(it => (
                  <div className="detail-total-row" key={it.id}>
                    <span>📶 {it.plan_name}{(it.quantity > 1 || it.cycle_months > 1) ? ` (${it.quantity} × ${fmt(it.monthly_rate)}${it.cycle_months > 1 ? ` × ${it.cycle_months} mo` : ""})` : ""}</span>
                    <span>{fmt(itemAmt(it))}</span>
                  </div>
                ))}
                {Number(selected.other_charges) > 0 && (
                  <div className="detail-total-row extra"><span>➕ Other Charges</span><span>+ {fmt(selected.other_charges)}</span></div>
                )}
                {Number(selected.discount) > 0 && (
                  <div className="detail-total-row discount"><span>🏷 Discount</span><span>− {fmt(selected.discount)}</span></div>
                )}
                <div className="detail-total-row grand"><span>Invoice Total</span><span>{fmt(selected.total_amount)}</span></div>
                <div className="detail-total-row dp"><span>💳 Paid</span><span>− {fmt(selected.amount_paid)}</span></div>
                <div className="detail-total-row balance"><span>🏦 Balance</span><span>{fmt(selected.balance)}</span></div>
                {prevBal > 0 && (
                  <div className="detail-total-row prev"><span>⚠ Previous Unpaid Balance</span><span>{fmt(prevBal)}</span></div>
                )}
              </div>

              <div className="modal-footer">
                <span className="esc-hint"><span className="esc-key">Esc</span> to close</span>
                <button className="btn-cancel" onClick={() => setSelected(null)}>Close</button>
                <button className="btn-print" onClick={printInvoice}>🖨️ Print</button>
                <button className="btn-print" style={{ background: "#047857" }} onClick={saveAsImage}>Save as PNG</button>
                <button className="btn-edit-sm" style={{ padding: "9px 18px", borderRadius: 8, fontWeight: 600, fontSize: 13 }}
                  onClick={() => setVoid(!isVoid)}>{isVoid ? "↩ Restore" : "🚫 Void"}</button>
                <button className="btn-confirm-del" onClick={deleteInvoice}>🗑 Delete</button>
              </div>
            </div>
          </div>
        )
      })()}

      {toast && <div className={`toast toast-${toast.type}`}>{toast.msg}</div>}
    </DashboardLayout>
  )
}