// One edge function for the customer and staff portals. Route = last path segment, e.g. /functions/v1/portal/signing
import { admin, button, FUNCTIONS_URL, LOGIN_URL, payTerms, caller, cors, corsAuth, dataUrlToBytes, emailShell, ensureUser, escapeHtml, firstNameOf, FROM, json, jsonAuth, logEvent, loginLink, noahSig, staffEmails, notifyOf, NOTIFY_ALLOWED, NOTIFY_DEFAULTS, money, REPLY_TO, sendEmail, SITE_URL, productNoun, productMaker, productWhat, balanceHow, h, MUTED, windowLabel, windowChoices, validWindow, noonVancouver } from "../_shared/common.ts";
// Team emails come from Noah, Shaun and Tovi's assistant (Dec 10, 2026, Shaun). noah@aquazen.ca is an alias on Shaun's inbox,
// so replies land with Shaun. Customer emails still come from Shaun or the salesperson.
const NOAH_FROM = "Noah at AquaZen <noah@mail.aquazen.ca>";
const NOAH_REPLY = "noah@aquazen.ca";
import { TUB_SPECS } from "../_shared/tubspecs.ts";
import { buildCommissionPdf } from "../_shared/commission.ts";
import { buildAgreementPdf, sha256Hex, toBase64 } from "../_shared/pdf.ts";
import { startCheckout, getSession, verifyWebhook, setupWebhook, cents } from "../_shared/stripe.ts";
import { createDepositInvoice, createBalanceInvoice, ensureSaleItem, invoiceBalance, qbAuthUrl, qbConfigured, qbDisconnect, qbExchange, qbLists, qbStatus } from "../_shared/qb.ts";

// ---- login-link ----
// POST {email, next?}  Emails a one-tap sign-in link. Always answers "ok" so it never reveals who has an account.

async function route_login_link(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* ignore */ }
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(req, { error: "Please enter a valid email address." }, 400);
  const next = String(body.next ?? "").startsWith("/") ? String(body.next) : "";
  const db = admin();

  let { data: prof } = await db.from("profiles").select("id,full_name,role,active").eq("email", email).maybeSingle();
  if (!prof) {
    const { data: isAdmin } = await db.rpc("is_admin_email", { e: email });
    if (isAdmin) {
      await db.auth.admin.createUser({ email, email_confirm: true });
      ({ data: prof } = await db.from("profiles").select("id,full_name,role,active").eq("email", email).maybeSingle());
    }
  }
  if (!prof || !prof.active) return json(req, { ok: true });

  const link = await loginLink(email, next);
  const isStaff = prof.role !== "customer";
  const why = isStaff
    ? "This keeps every deal, agreement and delivery in one place, so nothing falls through the cracks and every customer gets the same great experience."
    : "Your portal keeps everything about your purchase in one place: your agreement, its details, delivery and, later, your warranty and care reminders. No digging through emails, and you can always reach me directly.";
  const setPw = next.startsWith("/login/?setpw=1");
  await sendEmail({
    from: FROM, to: email, reply_to: REPLY_TO,
    subject: setPw ? "Set your password for AquaZen" : "Your sign-in link for AquaZen",
    html: emailShell({
      preheader: setPw ? "Tap to choose your password. The link works once and expires in an hour." : "Tap to sign in. The link works once and expires in an hour.",
      body: `<p>Hi ${firstNameOf(prof.full_name)},</p><p>${setPw
        ? "Here's your link to choose a password. Once it's set, you can sign in any time with your email and password, with no waiting for an email. The link works once and expires in an hour."
        : "Here's your link to sign in. It works once and expires in an hour."}</p>
${button(link, setPw ? "Choose my password" : "Sign in")}<p style="color:${MUTED}">${why}</p>
<p style="color:${MUTED};font-size:14px">If you didn't ask for this, ignore this email. Nobody can sign in without this link.</p><p>Shaun</p>`,
    }),
    text: `Sign in to AquaZen: ${link}\n\nThe link works once and expires in an hour. If you didn't ask for this, ignore this email.`,
  });
  return json(req, { ok: true });
}

// ---- staff welcome with a password invite that never expires ----
// The button opens /login/?invite=<token>; they create their password once and the token is used up.
// Sending again replaces the token (the old button stops working).
// deno-lint-ignore no-explicit-any
async function sendWelcome(id: string, email: string, name: string, role: string, prof: any) {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
  await admin().from("staff_invites").upsert({ user_id: id, token, sent_at: new Date().toISOString(), used_at: null });
  const link = `${LOGIN_URL}?invite=${token}`;
  await sendEmail({
    from: FROM, to: email, reply_to: REPLY_TO, subject: "Welcome to the AquaZen team",
    html: emailShell({
      preheader: "Create your password and you're in.",
      body: `<p>Hi ${firstNameOf(name)},</p><p>You've been added to the AquaZen team as ${role === "admin" ? "an admin" : role === "delivery" ? "part of our delivery team" : "a salesperson"}. ${role === "delivery" ? "Your portal shows every delivery coming up, with the address and what's going out. On delivery day you record the serial number and take a few photos of the tub in place, right from your phone, so the customer's warranty details are on file and they never have to hunt for them." : "The staff portal is where we follow every customer from their first question to their first soak."}</p>
${accessHtml({ ...prof, id })}
<p><b>To get started, tap the button and create your password.</b> It takes a few seconds, and the button keeps working until you've made your password, so there's no rush.</p>
${button(link, "Create my password")}
<p>After that, sign in any time at <a href="${LOGIN_URL}">aquazen.ca/login</a> with ${email} and your password.</p>
<p style="color:${MUTED}">${role === "delivery" ? "Every customer should feel looked after from the first call to their first soak, and delivery day is the moment they remember." : "We run everything through the portal so every customer gets the same honest, simple experience, and so nothing slips through the cracks."} If you need something you can't open, ask Shaun.</p><p>Shaun</p>`,
    }),
  });
}

// ---- invite-accept (public) ----
// GET ?t=token -> { name, email } while the invite is unused. POST { t, password } sets their password once.
async function route_invite_accept(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const db = admin();
  const url = new URL(req.url);
  // deno-lint-ignore no-explicit-any
  const b: any = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  const t = String(b.t ?? url.searchParams.get("t") ?? "").trim();
  if (!/^[0-9a-f]{48}$/.test(t)) return json(req, { error: "used" }, 404);
  const { data: inv } = await db.from("staff_invites").select("user_id, used_at").eq("token", t).maybeSingle();
  if (!inv || inv.used_at) return json(req, { error: "used" }, 404);
  const { data: p } = await db.from("profiles").select("id, email, full_name, role, active").eq("id", inv.user_id).maybeSingle();
  if (!p || !p.active || !["admin", "staff", "delivery"].includes(p.role)) return json(req, { error: "used" }, 404);
  if (req.method !== "POST") return json(req, { name: firstNameOf(p.full_name || ""), email: p.email });
  const pw = String(b.password ?? "");
  if (pw.length < 8) return json(req, { error: "Please use at least 8 characters." }, 400);
  const { error } = await db.auth.admin.updateUserById(p.id, { password: pw, email_confirm: true });
  if (error) return json(req, { error: /weak|short|pwned|leaked/i.test(error.message) ? "Please choose a stronger password." : "Couldn't save that. Please try again." }, 400);
  const now = new Date().toISOString();
  await db.from("staff_invites").update({ used_at: now }).eq("user_id", p.id);
  await db.from("profiles").update({ password_set_at: now }).eq("id", p.id);
  return json(req, { ok: true, email: p.email });
}

// ---- password-set: the signed-in person chose a password the other way (login page link) ----
async function route_password_set(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me) return jsonAuth(req, { error: "Sign in first." }, 401);
  await admin().from("profiles").update({ password_set_at: new Date().toISOString() }).eq("id", me.user.id);
  await admin().from("staff_invites").update({ used_at: new Date().toISOString() }).eq("user_id", me.user.id).is("used_at", null);
  return jsonAuth(req, { ok: true });
}

// ---- invite-staff ----
// POST {email, full_name, phone?}  Admins only. Creates a salesperson login and emails them a welcome with a sign-in link.

async function route_invite_staff(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await adminWith(req, "team");
  if (!me) return jsonAuth(req, { error: "Only an admin with Team access can add team members." }, 403);
  const b = await req.json().catch(() => ({}));
  const email = String(b.email ?? "").trim().toLowerCase();
  const name = String(b.full_name ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || !name) return jsonAuth(req, { error: "Enter a name and a valid email." }, 400);
  const role = b.role === "admin" ? "admin" : b.role === "delivery" ? "delivery" : "staff";
  const db = admin();
  const { data: was } = await db.from("profiles").select("id, role, active").eq("email", email).maybeSingle();
  if (was && was.id === me.user.id) return jsonAuth(req, { error: "That's you." }, 400);
  const id = await ensureUser(email, name, role);
  const { menus, notify } = cleanAccess(role, b);
  const prof = { role, full_name: name, phone: String(b.phone ?? "") || null, active: true, removed_at: null, menus, notify };
  await db.from("profiles").update(prof).eq("id", id);
  const a = accessSummary({ ...prof, id });
  await teamLog(me.user.id, id, `${was && !was.active ? "added back and re-invited" : "invited"} as ${a.role}; can open: ${a.rooms.join(", ") || "nothing"}; emails: ${a.emails.join(", ") || "none"}`);
  await sendWelcome(id, email, name, role, prof);
  return jsonAuth(req, { ok: true, id, back: !!(was && !was.active) });
}

// ---- send-for-signature ----
// POST {sale_id, rep_signature (PNG data URL), email_customer: boolean}
// The salesperson signs as company representative and locks the agreement. Returns a link for the customer to sign.

async function route_send_for_signature(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || !["admin", "staff"].includes(me.profile.role)) return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: sale } = await db.from("sales").select("*, customers(*)").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!sale) return jsonAuth(req, { error: "Sale not found." }, 404);
  if (me.profile.role !== "admin" && sale.salesperson_id !== me.user.id) return jsonAuth(req, { error: "This isn't your sale." }, 403);
  if (!["draft", "awaiting_customer"].includes(sale.status)) return jsonAuth(req, { error: "This agreement is already signed." }, 409);

  const c = sale.customers;
  const missing = [];
  if (!c?.name) missing.push("customer name");
  if (!c?.email) missing.push("customer email");
  if (!sale.tub_model && !sale.sauna_model) missing.push("a product model");
  if (Number(sale.total) <= 0) missing.push("pricing");
  if (Number(sale.deposit) > Number(sale.total)) missing.push("a deposit no bigger than the total");
  if (missing.length) return jsonAuth(req, { error: `Before sending, please add ${missing.join(", ")}.` }, 400);

  let patch: Record<string, unknown> = {};
  if (sale.status === "draft") {
    const sig = dataUrlToBytes(String(b.rep_signature ?? ""));
    if (!sig) return jsonAuth(req, { error: "Please sign in the box first." }, 400);
    const path = `${sale.id}/rep-signature.png`;
    const up = await db.storage.from("agreements").upload(path, sig, { contentType: "image/png", upsert: true });
    if (up.error) return jsonAuth(req, { error: "Couldn't save the signature. Try again." }, 500);
    const { data: tv } = await db.rpc("current_terms_version");
    patch = {
      status: "awaiting_customer", rep_signature_path: path, rep_signed_at: new Date().toISOString(),
      rep_name: me.profile.full_name || me.profile.email, terms_version: tv,
    };
  }
  const token = crypto.randomUUID();
  patch = { ...patch, sign_token: token, sign_token_expires: new Date(Date.now() + 14 * 86400_000).toISOString() };
  const { error } = await db.from("sales").update(patch).eq("id", sale.id);
  if (error) return jsonAuth(req, { error: "Couldn't update the sale." }, 500);
  await logEvent(sale.id, sale.status === "draft" ? "rep_signed" : "link_resent", me.user.id);

  const signUrl = `${SITE_URL}/sign/?t=${token}`;
  if (b.email_customer) {
    const what = productWhat(sale, true);
    await sendEmail({
      from: FROM, to: c.email, reply_to: REPLY_TO, subject: `Your Zen is ready to sign, ${firstNameOf(c.name)}`,
      html: emailShell({
        preheader: "Review your agreement and sign online in a couple of minutes.",
        body: `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p>
<p>Thank you for choosing us for your ${escapeHtml(what.trim())}. Your sales agreement is ready. Please read it over and sign online. It takes a couple of minutes on your phone or computer.</p>
${button(signUrl, "Review and sign")}
${Number(sale.deposit) > 0 ? `<p>Once you've signed, you can pay your ${payTerms(sale).full ? `${money(sale.deposit)} in full` : `${money(sale.deposit)} deposit`} right there on the same page, ${payTerms(sale).how}, so your order goes in straight away.</p>` : ""}
<p style="color:${MUTED}">We do this online so you have a clear copy of everything we agreed, in writing, with nothing left to memory. When you sign, you'll also choose the two weeks you'd like your delivery, or as soon as possible. Then you'll get a copy by email with what to do to get your spot ready.</p>
<p>If anything doesn't look right, don't sign. Just reply or call me at 236-304-4424 and we'll fix it.</p><p>Shaun</p>`,
      }),
    });
    await logEvent(sale.id, "link_emailed", me.user.id, { to: c.email });
  }
  return jsonAuth(req, { ok: true, sign_url: signUrl });
}

// ---- signing ----
// GET ?t=token  -> agreement details for the customer to review.
// POST {t, signature, typed_name, agree:true} -> customer signs; PDF is created, account made, welcome email sent.

const PUBLIC_FIELDS = ["number","status","sale_date","product_type","tub_make","tub_model","shell_colour","siding","water_care","stereo","starter_kit","steps","lifter","spa_cover","other","est_delivery","hot_tub_value","sauna_make","sauna_model","sauna_electrical","sauna_total","notes","delivery_fee","tax_rate","tax","total","deposit","balance","payment_type","pay_methods","balance_method","rep_name","rep_signed_at","terms_version","delivery_window","msrp","zen_price","coupon","promo_code","promo_amount","extras","extras_total"];

async function load(token: string) {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
  const { data } = await admin().from("sales").select("*, customers(*)").eq("sign_token", token).maybeSingle();
  return data;
}

async function route_signing(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const db = admin();

  if (req.method === "GET") {
    const sale = await load(new URL(req.url).searchParams.get("t") ?? "");
    if (!sale) return json(req, { error: "This signing link isn't valid. Call or text Shaun at 236-304-4424 for a new one." }, 404);
    if (sale.status !== "awaiting_customer") return json(req, { error: "This agreement has already been signed.", signed: true }, 409);
    if (new Date(sale.sign_token_expires) < new Date()) return json(req, { error: "This signing link has expired. Call or text Shaun at 236-304-4424 for a new one." }, 410);
    const { data: terms } = await db.from("agreement_terms").select("*").eq("version", sale.terms_version).single();
    const out: Record<string, unknown> = {};
    for (const k of PUBLIC_FIELDS) out[k] = sale[k];
    const c = sale.customers;
    out.customer = { name: c.name, address: c.address, city_pc: c.city_pc, cell: c.cell, email: c.email, heard_about: c.heard_about };
    out.terms = terms;
    // Delivery windows the customer can choose from: ASAP, then two-week windows.
    out.windows = windowChoices().map((v) => ({ value: v, label: windowLabel(v) }));
    return json(req, out);
  }

  const b = await req.json().catch(() => ({}));
  const sale = await load(String(b.t ?? ""));
  if (!sale || sale.status !== "awaiting_customer" || new Date(sale.sign_token_expires) < new Date())
    return json(req, { error: "This signing link isn't valid any more. Call or text Shaun at 236-304-4424 for a new one." }, 410);
  if (b.agree !== true) return json(req, { error: "Please tick the box to confirm you agree." }, 400);
  const typed = String(b.typed_name ?? "").trim().slice(0, 120);
  if (typed.length < 2) return json(req, { error: "Please type your full name." }, 400);
  const sig = dataUrlToBytes(String(b.signature ?? ""));
  if (!sig) return json(req, { error: "Please draw your signature in the box." }, 400);
  const win = String(b.delivery_window ?? "");
  if (!validWindow(win)) return json(req, { error: "Please choose when you'd like your delivery." }, 400);
  sale.delivery_window = win;

  const c = sale.customers;
  const now = new Date().toISOString();
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 300);
  const custPath = `${sale.id}/customer-signature.png`;
  await db.storage.from("agreements").upload(custPath, sig, { contentType: "image/png", upsert: true });
  const repSig = sale.rep_signature_path
    ? new Uint8Array(await (await db.storage.from("agreements").download(sale.rep_signature_path)).data!.arrayBuffer())
    : null;
  const { data: terms } = await db.from("agreement_terms").select("*").eq("version", sale.terms_version).single();
  const signed = { ...sale, customer_signed_at: now, customer_typed_name: typed, customer_sign_ip: ip, customer_sign_ua: ua };
  const pdfBytes = await buildAgreementPdf({ sale: signed, customer: c, terms, repSig, custSig: sig });
  const pdfPath = `${sale.id}/agreement-${sale.number}.pdf`;
  await db.storage.from("agreements").upload(pdfPath, pdfBytes, { contentType: "application/pdf", upsert: true });
  const hash = await sha256Hex(pdfBytes);

  // Customer account (so they can use the portal)
  const userId = await ensureUser(c.email, c.name, "customer");
  if (!c.user_id) await db.from("customers").update({ user_id: userId }).eq("id", c.id);

  await db.from("sales").update({
    status: "signed", customer_signed_at: now, customer_typed_name: typed, customer_sign_ip: ip, customer_sign_ua: ua,
    delivery_window: win, customer_signature_path: custPath, agreement_pdf_path: pdfPath, agreement_sha256: hash, sign_token: null,
  }).eq("id", sale.id);
  await logEvent(sale.id, "customer_signed", userId, { ip, sha256: hash, delivery_window: win });

  const after = await afterSigned(sale, c, pdfBytes, "online");
  const pt = payTerms(sale);
  // The signing page shows the pay button right away, so the customer can sign and pay in one go.
  return json(req, {
    ok: true, number: sale.number, pay_link: after.payLink, amount: Number(sale.deposit), balance: Number(sale.balance),
    full: pt.full, pay_label: pt.button, how: pt.how, window: windowLabel(win),
  });
}

// The payment paragraph used in customer emails: what they owe now, why it matters, and the pay button if there is one.
function payWhy(sale: any, link: string | null) {
  const p = payTerms(sale);
  const why = p.full
    ? `Your total is ${money(sale.deposit)}, paid in full as we agreed. Paying it confirms your order with ${escapeHtml(productMaker(sale))} so your ${productNoun(sale)} can be built and shipped to us, and there's nothing left to pay on delivery day.`
    : `Your deposit is ${money(sale.deposit)}, as we agreed. Paying it confirms your order with ${escapeHtml(productMaker(sale))} so your ${productNoun(sale)} can be built and shipped to us. ${sale.balance_method && sale.balance_method !== "before_delivery" ? `Your remaining balance of ${money(sale.balance)} will be paid ${balanceHow(sale)}, as we agreed.` : `Your remaining balance of ${money(sale.balance)} is due two weeks before delivery.`}`;
  return link
    ? `<p>${why} You can pay securely online by card, right from your phone or computer:</p>${button(link, p.button)}`
    : `<p>${why} I'll be in touch about payment.</p>`;
}

// Everything that happens once an agreement is signed, online or on paper:
// QuickBooks deposit invoice, welcome email with delivery prep and the portal, and a notice to the salesperson and admins.
async function afterSigned(sale: any, c: any, pdfBytes: Uint8Array, method: "online" | "paper") {
  const db = admin();
  // The crew that planned this delivery before they bought (Dec 15, 2026) gets the job.
  try {
    const { data: fresh } = await db.from("sales").select("delivery_team_id").eq("id", sale.id).maybeSingle();
    const { data: pc } = await db.from("customers").select("delivery_team_id").eq("id", sale.customer_id ?? "").maybeSingle();
    if (!fresh?.delivery_team_id && pc?.delivery_team_id) {
      await db.from("sales").update({ delivery_team_id: pc.delivery_team_id, crew_accepted_at: null }).eq("id", sale.id);
      await crewEmail(sale.id, "new", pc.delivery_team_id);
    }
  } catch (e) { console.error("planned crew", e); }
  // The customer's own pay page (Stripe's secure checkout), so the welcome email and signing page can carry a Pay now button.
  let payLink: string | null = null, invoiceProblem = "";
  try { if (amountDue({ ...sale, status: "signed" })) payLink = await payLinkFor(sale); }
  catch (e) { console.error("pay link", e); invoiceProblem = String((e as Error).message ?? e); }

  // Congratulations, from the salesperson who sold it: both guides attached, and how to set up their account.
  const setup = await loginLink(c.email, "/login/?setpw=1");
  const what = productWhat(sale);
  const pt = payTerms(sale);
  const { data: seller } = await db.from("profiles").select("full_name, email").eq("id", sale.salesperson_id ?? "").maybeSingle();
  const repName = (seller?.full_name || sale.rep_name || "Shaun McAvoy").trim();
  const repFirst = firstNameOf(repName) || "Shaun";
  const repEmail = seller?.email || REPLY_TO;
  const local = (repEmail.split("@")[0] || "shaun").toLowerCase().replace(/[^a-z0-9._-]/g, "") || "shaun";
  try {
    await sendEmail({
      from: `${repFirst} at AquaZen <${local}@mail.aquazen.ca>`, to: c.email, reply_to: repEmail,
      subject: `Congratulations, ${firstNameOf(c.name)}. You found your Zen.`,
      html: emailShell({
        preheader: "Your signed agreement, pre-delivery guide and owner's manual are attached, plus how to set up your account.",
        body: `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p>
<p style="font-size:24px;font-weight:600;letter-spacing:-0.01em;margin:0 0 10px">Congratulations.</p>
<p>You've just made room in your life for a place of peace at home. A place to slow down, recover and reconnect with yourself and the people you love, every single day. I'm really glad I got to help you find it, and you picked a great ${productNoun(sale)}.</p>
<p>Thank you for trusting me with your ${escapeHtml(what)}. ${method === "paper" ? `You have your signed paper copy, and a digital copy of agreement #${sale.number} is attached so it's always easy to find.` : `Your signed agreement (#${sale.number}) is attached for your records.`}</p>
${sale.delivery_window ? `${h("Your delivery window")}<p><b>${escapeHtml(windowLabel(sale.delivery_window))}</b>. ${sale.delivery_window === "asap" ? "We'll get your order moving right away and call you to set the day." : "We'll call you as that window gets close to set the exact day."} Need to change it? Just call or text me.</p>` : ""}
${h("Set up your account")}
<p>Your AquaZen account is where everything lives: your agreement, your ${productNoun(sale)}'s details, where your order stands, your Delivery Prep checklist (with the photos we need of the way in), your delivery photos and serial number, our water care guides, and the button to request service if you ever need it. It's the fastest way to reach us, and nothing gets lost in an inbox.</p>
<p><b>1.</b> Tap <b>Set up my account</b> below.<br>
<b>2.</b> Choose a password.<br>
<b>3.</b> That's it. From now on, sign in any time at <b>aquazen.ca/login</b> with this email address and your password.</p>
${button(setup, "Set up my account")}
<p style="color:${MUTED};font-size:14px">For your security the button works once and expires in an hour. If it has expired, go to aquazen.ca/login, enter this email and tap "Email me a link to set my password".</p>
${h("Your two guides (attached)")}
<p><b>Your pre-delivery guide.</b> Please read it before we book your delivery. A solid, level base, a clear path from the street and a plan for the power are what make delivery day smooth, and they protect your warranty. It also introduces our electrical partner. We recommend having them wire your ${productNoun(sale)} after delivery, so he only has to come once. Twenty minutes with the guide now saves a rescheduled delivery later.</p>
<p><b>Your owner's manual.</b> This one's for after delivery: water care, filters and your control panel. Your ${productNoun(sale)} does most of the work, so looking after it takes a few minutes a week and your time goes into enjoying it.</p>
${h(pt.full ? "Your payment" : "Your deposit")}
${payWhy(sale, payLink)}
<p style="color:${MUTED}">I don't think of this as a one-time sale. We set you up with the right equipment from day one so your water stays clean and easy, and you spend your time enjoying it, not fixing it. Call or text us any time at 236-304-4424, or just reply to this email.</p>
<p>${escapeHtml(repFirst)}</p>`,
      }),
      attachments: [
        { filename: `AquaZen Sales Agreement #${sale.number}.pdf`, content: toBase64(pdfBytes) },
        { filename: "AquaZen Pre-Delivery Guide.pdf", path: `${SITE_URL}/assets/docs/aquazen-pre-delivery-guide.pdf` },
        { filename: "AquaZen Owner's Manual.pdf", path: `${SITE_URL}/assets/docs/aquazen-owners-manual.pdf` },
      ],
    });
    await logEvent(sale.id, "welcome_sent", null, { to: c.email });
  } catch (e) {
    console.error("welcome email failed", e);
    await logEvent(sale.id, "welcome_failed", null, { error: String(e) });
  }

  // Let the salesperson and admins know
  try {
    const to = await staffEmails("sales", sale.salesperson_id);
    const webOrder = !sale.rep_signature_path && sale.rep_name === "AquaZen" && method === "online";
    if (to.length) await sendEmail({
      from: NOAH_FROM, reply_to: NOAH_REPLY, to, subject: webOrder ? `Online order signed: agreement #${sale.number}, ${c.name}. Secure it, then countersign` : `Signed: agreement #${sale.number}, ${c.name}`,
      html: emailShell({ team: true, preheader: `${c.name} signed agreement #${sale.number}.`, body:
        `<p>${escapeHtml(c.name)} ${method === "paper" ? "signed on paper:" : "just signed"} agreement #${sale.number} for the ${escapeHtml(what)}. Total ${money(sale.total)}. They agreed to pay ${pt.full ? "in full" : `a deposit of ${money(sale.deposit)}`} ${pt.how}.</p>
${Number(sale.deposit) > 0 ? `<p><b>Payment isn't in yet.</b> You'll get a separate "${pt.full ? "Paid in full" : "Deposit paid"}" email the moment their card payment goes through. Until then, don't order from the manufacturer. If their card is declined, you'll get an email about that too.</p>` : ""}
<p>Delivery window: <b>${escapeHtml(windowLabel(sale.delivery_window) || "not chosen")}</b>.</p><p>They've been sent their signed copy, how to get their spot ready and a link to their portal.</p>
${webOrder ? `<p style="background:#fffaf0;border:2px solid #f0bf33;border-radius:10px;padding:12px 14px"><b>This one came in online, so it needs your signature.</b> Once payment is in, secure their hot tub with AquaSolus, then open the order and countersign. They'll get the agreement signed by both of you and an email that their hot tub is ordered and theirs.</p>` : ""}
${Number(sale.deposit) > 0 && !payLink ? `<p style="background:#fff4e5;border-radius:10px;padding:12px 14px"><b>No pay link went to the customer.</b> ${escapeHtml(invoiceProblem || "The pay link couldn't be created.")} Once that's sorted, open the sale and tap "Email pay link to customer".</p>` : ""}${button(`${SITE_URL}/staff/#sale-${sale.id}`, "Open in staff portal")}` }),
      attachments: [{ filename: `Agreement #${sale.number}.pdf`, content: toBase64(pdfBytes) }],
    });
  } catch (e) { console.error("staff notice failed", e); }
  return { payLink };
}

// What a sale still needs before it can be signed (online or on paper).
function missingForSigning(sale: any) {
  const c = sale.customers, missing: string[] = [];
  if (!c?.name) missing.push("customer name");
  if (!c?.email) missing.push("customer email");
  if (!sale.tub_model && !sale.sauna_model) missing.push("a product model");
  if (Number(sale.total) <= 0) missing.push("pricing");
  if (Number(sale.deposit) > Number(sale.total)) missing.push("a deposit no bigger than the total");
  return missing;
}

async function staffSale(req: Request, saleId: string) {
  const me = await caller(req);
  if (!me || !["admin", "staff"].includes(me.profile.role)) return { err: jsonAuth(req, { error: "Please sign in as staff." }, 401) };
  const { data: sale } = await admin().from("sales").select("*, customers(*)").eq("id", saleId).maybeSingle();
  if (!sale) return { err: jsonAuth(req, { error: "Sale not found." }, 404) };
  if (me.profile.role !== "admin" && sale.salesperson_id !== me.user.id) return { err: jsonAuth(req, { error: "This isn't your sale." }, 403) };
  return { me, sale };
}

// A short-lived https link to a PDF (private bucket). Phones and in-app browsers (Google app, Facebook, Instagram)
// can't open a PDF built on the page, but they can always open a link.
async function pdfLinks(bucket: string, path: string, name: string, bytes?: Uint8Array) {
  const db = admin();
  if (bytes) { const up = await db.storage.from(bucket).upload(path, bytes, { contentType: "application/pdf", upsert: true }); if (up.error) return {}; }
  const [o, d] = await Promise.all([db.storage.from(bucket).createSignedUrl(path, 600), db.storage.from(bucket).createSignedUrl(path, 600, { download: name })]);
  return { url: o.data?.signedUrl, download_url: d.data?.signedUrl };
}

// ---- agreement-print ----
// POST {sale_id}  Staff. Signed sale: returns the signed copy. Unsigned sale: returns a printable copy with blank
// signature and date lines, for signing in person on paper. Response: {pdf: base64}.
async function route_agreement_print(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const b = await req.json().catch(() => ({}));
  const r = await staffSale(req, String(b.sale_id ?? ""));
  if (r.err) return r.err;
  const { me, sale } = r;
  const db = admin();
  if (sale.agreement_pdf_path) {
    const f = await db.storage.from("agreements").download(sale.agreement_pdf_path);
    if (f.error || !f.data) return jsonAuth(req, { error: "Couldn't load the signed agreement." }, 500);
    const nm = `AquaZen agreement ${sale.number}.pdf`;
    return jsonAuth(req, { pdf: toBase64(new Uint8Array(await f.data.arrayBuffer())), signed: true, name: nm, ...(await pdfLinks("agreements", sale.agreement_pdf_path, nm)) });
  }
  const missing = missingForSigning(sale);
  if (missing.length) return jsonAuth(req, { error: `Before printing, please add ${missing.join(", ")}.` }, 400);
  const { data: tv } = await db.rpc("current_terms_version");
  const version = sale.terms_version ?? tv;
  const { data: terms } = await db.from("agreement_terms").select("*").eq("version", version).single();
  const repName = sale.rep_name ?? (me!.profile.full_name || me!.profile.email);
  const pdfBytes = await buildAgreementPdf({ sale: { ...sale, rep_name: repName, terms_version: version }, customer: sale.customers, terms, mode: "paper-blank" });
  if (!b.preview) await logEvent(sale.id, "printed_for_paper", me!.user.id);
  const nm = `AquaZen ${b.preview ? "quote" : "agreement"} ${sale.number}${sale.customers?.name ? " - " + String(sale.customers.name).replace(/[\\/:*?"<>|]+/g, "") : ""}.pdf`;
  return jsonAuth(req, { pdf: toBase64(pdfBytes), signed: false, name: nm, ...(await pdfLinks("agreements", `${sale.id}/print-${b.preview ? "quote" : "paper"}.pdf`, nm, pdfBytes)) });
}

// ---- paper-signed ----
// POST {sale_id, photos?: [dataUrl jpeg/png]}  Staff. Records that the agreement was signed in person on paper,
// stores a record PDF (with photos of the signed pages), then runs the same welcome steps as an online signing.
async function route_paper_signed(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const b = await req.json().catch(() => ({}));
  const r = await staffSale(req, String(b.sale_id ?? ""));
  if (r.err) return r.err;
  const { me, sale } = r;
  if (!["draft", "awaiting_customer"].includes(sale.status)) return jsonAuth(req, { error: "This agreement is already signed." }, 409);
  const missing = missingForSigning(sale);
  if (missing.length) return jsonAuth(req, { error: `Before marking it signed, please add ${missing.join(", ")}.` }, 400);
  if (b.confirm !== true) return jsonAuth(req, { error: "Please confirm both of you signed the paper copies." }, 400);

  const db = admin();
  const photos: { bytes: Uint8Array; type: string }[] = [];
  const rawPhotos = Array.isArray(b.photos) ? b.photos.slice(0, 6) : [];
  for (const d of rawPhotos) {
    const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(d));
    if (!m) return jsonAuth(req, { error: "Photos must be JPG or PNG images." }, 400);
    const bin = atob(m[2]);
    if (bin.length > 4_000_000) return jsonAuth(req, { error: "One of the photos is too large. Try again." }, 400);
    photos.push({ bytes: Uint8Array.from(bin, (ch) => ch.charCodeAt(0)), type: m[1] });
  }
  const photoPaths: string[] = [];
  for (let i = 0; i < photos.length; i++) {
    const path = `${sale.id}/paper-page-${i + 1}.${photos[i].type === "image/png" ? "png" : "jpg"}`;
    await db.storage.from("agreements").upload(path, photos[i].bytes, { contentType: photos[i].type, upsert: true });
    photoPaths.push(path);
  }

  const now = new Date().toISOString();
  const c = sale.customers;
  const { data: tv } = await db.rpc("current_terms_version");
  const version = sale.terms_version ?? tv;
  const { data: terms } = await db.from("agreement_terms").select("*").eq("version", version).single();
  const repName = sale.rep_name ?? (me!.profile.full_name || me!.profile.email);
  const signed = { ...sale, rep_name: repName, rep_signed_at: sale.rep_signed_at ?? now, customer_signed_at: now, customer_typed_name: c.name, terms_version: version };
  const pdfBytes = await buildAgreementPdf({ sale: signed, customer: c, terms, mode: "paper-signed", photos });
  const pdfPath = `${sale.id}/agreement-${sale.number}.pdf`;
  await db.storage.from("agreements").upload(pdfPath, pdfBytes, { contentType: "application/pdf", upsert: true });
  const hash = await sha256Hex(pdfBytes);

  const userId = await ensureUser(c.email, c.name, "customer");
  if (!c.user_id) await db.from("customers").update({ user_id: userId }).eq("id", c.id);

  const { error } = await db.from("sales").update({
    status: "signed", signing_method: "paper", rep_name: repName, rep_signed_at: signed.rep_signed_at, terms_version: version,
    customer_signed_at: now, customer_typed_name: c.name, agreement_pdf_path: pdfPath, agreement_sha256: hash,
    paper_photo_paths: photoPaths, sign_token: null,
  }).eq("id", sale.id);
  if (error) return jsonAuth(req, { error: "Couldn't update the sale." }, 500);
  await logEvent(sale.id, "paper_signed", me!.user.id, { photos: photoPaths.length, sha256: hash });

  await afterSigned({ ...signed, status: "signed" }, c, pdfBytes, "paper");
  return jsonAuth(req, { ok: true, number: sale.number });
}

// ---- sale-progress ----
// POST {sale_id, action: "balance_paid" | "scheduled" | "delivered" | "undo_balance" | "undo_scheduled" | "undo_delivered", date?, serial_number?, notes?, email_customer?}
// Staff record what happens after the deposit, so each customer sits in the right group.
async function route_sale_progress(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const b = await req.json().catch(() => ({}));
  const r = await staffSale(req, String(b.sale_id ?? ""));
  if (r.err) return r.err;
  const { me, sale } = r;
  if (["draft", "awaiting_customer", "cancelled"].includes(sale.status)) return jsonAuth(req, { error: "This sale hasn't been signed yet." }, 409);
  const when = b.date && /^\d{4}-\d{2}-\d{2}/.test(String(b.date)) ? noonVancouver(String(b.date).slice(0, 10)) : new Date().toISOString();
  const db = admin();
  let patch: Record<string, unknown> = {};
  switch (b.action) {
    case "balance_paid": patch = { balance_paid_at: when }; break;
    case "undo_balance": patch = { balance_paid_at: null }; break;
    case "delivered": {
      patch = { status: "delivered", delivered_at: when };
      const serial = String(b.serial_number ?? "").trim().slice(0, 80);
      if (serial) patch.serial_number = serial;
      if (b.notes) patch.delivery_notes = String(b.notes).slice(0, 2000);
      break;
    }
    case "undo_delivered": patch = { status: sale.deposit_paid_at ? "deposit_paid" : "signed", delivered_at: null }; break;
    case "scheduled": {
      const day = String(b.date ?? "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return jsonAuth(req, { error: "Choose the delivery day." }, 400);
      patch = { status: sale.status === "delivered" ? "delivered" : "delivery_scheduled", delivery_date: day };
      if (day !== sale.delivery_date) patch.crew_accepted_at = null; // the crew confirms the new day
      // The crew marked this day off (Dec 15, 2026): warn, and book only if they say so.
      if (sale.delivery_team_id && b.override !== true) {
        const { data: cp } = await db.from("profiles").select("company_name, full_name, blackout_days, blackout_dates").eq("id", sale.delivery_team_id).maybeSingle();
        if (crewOff(cp, day)) return jsonAuth(req, { error: `${cp?.company_name || cp?.full_name || "The crew"} marked ${dayLong(day)} as a day they can't work. Pick another day, or call them first and book it anyway.`, blocked: true }, 409);
      }
      break;
    }
    case "undo_scheduled": patch = { status: sale.deposit_paid_at ? "deposit_paid" : "signed", delivery_date: null, crew_accepted_at: null }; break;
    default: return jsonAuth(req, { error: "Unknown action." }, 400);
  }
  const { error } = await db.from("sales").update(patch).eq("id", sale.id);
  if (error) return jsonAuth(req, { error: "Couldn't update the sale." }, 500);
  await logEvent(sale.id, String(b.action), me!.user.id, b.serial_number ? { serial: String(b.serial_number) } : null);
  // The crew hears about the day, with the customer's name and phone, once it's booked; and if it's taken off.
  if (sale.delivery_team_id && sale.status !== "delivered") {
    if (b.action === "scheduled" && patch.delivery_date !== sale.delivery_date) await crewEmail(sale.id, sale.delivery_date ? "changed" : "booked", sale.delivery_team_id);
    if (b.action === "undo_scheduled" && sale.delivery_date) await crewEmail(sale.id, "unbooked", sale.delivery_team_id);
  }
  // Let the customer know their delivery day, and why getting ready matters.
  if (b.action === "scheduled" && b.email_customer && sale.customers?.email) {
    const c = sale.customers, day = new Date(`${patch.delivery_date}T12:00:00Z`).toLocaleDateString("en-CA", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });
    try {
      await sendEmail({
        from: FROM, to: c.email, reply_to: REPLY_TO, subject: `Your Zen is coming on ${day}`,
        html: emailShell({ preheader: "Your delivery day is booked. Here's how to get ready.", body:
          `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p><p>Your ${escapeHtml(productWhat(sale))} is booked for delivery on <b>${escapeHtml(day)}</b>. I'll confirm the time with you the day before.</p>
${h("Before we arrive")}
<p>Please make sure the base is finished and level and the path from the street is clear. That's what lets us set your ${productNoun(sale)} in place without a hitch. Our delivery team sets it in place; they don't connect or fill it. After delivery, the electrician connects it, then you fill it and start it up. The water takes about 8 to 12 hours to heat, so your first soak is usually the next day. The checklist on page 7 of your <a href="${SITE_URL}/assets/docs/aquazen-pre-delivery-guide.pdf">pre-delivery guide</a> covers everything.</p>
${Number(sale.balance) > 0 && !sale.balance_paid_at ? `<p>Your balance of ${money(sale.balance)} is due two weeks before delivery, so delivery day is simple, with nothing to sort out at the door.</p>` : ""}
<p style="color:${MUTED}">Need to change the day? Call or text me at 236-304-4424.</p><p>Shaun</p>` }),
      });
      await logEvent(sale.id, "delivery_emailed", me!.user.id, { to: c.email });
    } catch (e) { console.error("delivery email", e); }
  }
  return jsonAuth(req, { ok: true });
}

// ---- customer-delete ----
// POST {customer_id}  Admins. Removes a customer, all their deals, signed files and photos, and their portal login.
// QuickBooks is left alone: invoices and payments stay in the books.
async function route_customer_delete(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || me.profile.role !== "admin") return jsonAuth(req, { error: "Only an admin can delete a customer." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: c } = await db.from("customers").select("id, user_id, email, name").eq("id", String(b.customer_id ?? "")).maybeSingle();
  if (!c) return jsonAuth(req, { error: "Customer not found." }, 404);
  const { data: sales } = await db.from("sales").select("id").eq("customer_id", c.id);
  // Signed agreements, signatures and photos live in folders named after each sale.
  for (const s of sales ?? []) {
    const { data: files } = await db.storage.from("agreements").list(s.id, { limit: 100 });
    if (files?.length) await db.storage.from("agreements").remove(files.map((f) => `${s.id}/${f.name}`));
  }
  // Access photos from the in-home consultation live in the customer's own folder.
  const { data: af } = await db.storage.from("agreements").list(`cust-${c.id}`, { limit: 100 });
  if (af?.length) await db.storage.from("agreements").remove(af.map((f) => `cust-${c.id}/${f.name}`));
  if (sales?.length) {
    // Signed sales are locked against edits, so this runs with the server's own key.
    const del = await db.from("sales").delete().in("id", sales.map((s) => s.id));
    if (del.error) return jsonAuth(req, { error: "Couldn't delete this customer's deals." }, 500);
  }
  const dc = await db.from("customers").delete().eq("id", c.id);
  if (dc.error) return jsonAuth(req, { error: "Couldn't delete the customer." }, 500);
  // Remove their portal login if it was only ever a customer login and no other customer record uses it.
  if (c.user_id) {
    const { data: prof } = await db.from("profiles").select("role").eq("id", c.user_id).maybeSingle();
    const { count } = await db.from("customers").select("id", { count: "exact", head: true }).eq("user_id", c.user_id);
    if (prof?.role === "customer" && !count) await db.auth.admin.deleteUser(c.user_id);
  }
  console.log("customer deleted", c.id, "by", me.user.id, "sales", (sales ?? []).length);
  return jsonAuth(req, { ok: true, deleted_sales: (sales ?? []).length });
}

// ---- sale-reopen ----
// POST {sale_id}  Takes an agreement that was sent but not yet signed back to a draft so it can be changed.
// The old signing link stops working, and the salesperson signs and sends it again after editing.
async function route_sale_reopen(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || !["admin", "staff"].includes(me.profile.role)) return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: sale } = await db.from("sales").select("id, number, status, salesperson_id, customer_signed_at, rep_signature_path").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!sale) return jsonAuth(req, { error: "Sale not found." }, 404);
  if (me.profile.role !== "admin" && sale.salesperson_id !== me.user.id) return jsonAuth(req, { error: "This isn't your sale." }, 403);
  if (sale.status !== "awaiting_customer" || sale.customer_signed_at) {
    return jsonAuth(req, { error: "Only agreements that haven't been signed yet can be edited. A signed agreement needs a new one written up." }, 409);
  }
  const { error } = await db.from("sales").update({
    status: "draft", sign_token: null, sign_token_expires: null, rep_signed_at: null, rep_signature_path: null,
  }).eq("id", sale.id).eq("status", "awaiting_customer");
  if (error) return jsonAuth(req, { error: "Couldn't reopen this agreement." }, 500);
  if (sale.rep_signature_path) await db.storage.from("agreements").remove([sale.rep_signature_path]);
  await logEvent(sale.id, "reopened", me.user.id);
  return jsonAuth(req, { ok: true });
}

// ---- past-sale ----
// POST  Admins. Records a sale made before the website (or outside it) so it counts in Financials.
// Creates the customer and a sold sale with its costs. No agreement, emails or QuickBooks invoice.
async function route_past_sale(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || me.profile.role !== "admin") return jsonAuth(req, { error: "Only an admin can record a past sale." }, 403);
  const b = await req.json().catch(() => ({}));
  const str = (v: unknown) => { const t = String(v ?? "").trim(); return t ? t.slice(0, 300) : null; };
  const n = (v: unknown) => { const x = Number(v); return isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : 0; };
  const type = ["hot_tub", "swim_spa", "mini_pool"].includes(b.product_type) ? b.product_type : "hot_tub";
  const name = str(b.name), model = str(b.model), date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.sale_date)) ? String(b.sale_date) : null;
  if (!name) return jsonAuth(req, { error: "Add the customer's name." }, 400);
  if (!model) return jsonAuth(req, { error: "Choose the model that was sold." }, 400);
  if (!date) return jsonAuth(req, { error: "Add the date it was sold." }, 400);
  if (!n(b.price)) return jsonAuth(req, { error: "Add the sale price before GST and PST." }, 400);
  const email = str(b.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return jsonAuth(req, { error: "That email doesn't look right." }, 400);
  const db = admin();
  const { data: cust, error: ce } = await db.from("customers").insert({
    name, email: email ? email.toLowerCase() : null, cell: str(b.cell), city_pc: str(b.city_pc), created_by: me.user.id,
  }).select("id").single();
  if (ce || !cust) return jsonAuth(req, { error: "Couldn't save the customer." }, 500);
  const sauna = false, addon = null;
  const sale: Record<string, unknown> = {
    customer_id: cust.id, salesperson_id: me.user.id, rep_name: me.profile.full_name || me.profile.email,
    product_type: type, sale_date: date, customer_signed_at: noonVancouver(date),
    status: b.status === "sold" ? "deposit_paid" : "delivered", signing_method: "paper", recorded_past: true,
    payment_type: "full", pay_methods: "both", delivery_fee: n(b.delivery_fee), notes: str(b.notes),
    tub_make: str(b.make) || "AquaSolus", tub_model: sauna ? null : model,
    hot_tub_value: sauna ? 0 : n(b.price),
    sauna_make: null, sauna_model: addon, sauna_total: 0,
    tax_rate: b.tax_rate === 0 || b.tax_rate === "0" ? 0 : 0.12,
  };
  if (sale.status === "delivered") sale.delivered_at = noonVancouver(date);
  const { data: row, error: se } = await db.from("sales").insert(sale).select("id, number").single();
  if (se || !row) {
    await db.from("customers").delete().eq("id", cust.id);
    console.error("past-sale", se);
    return jsonAuth(req, { error: "Couldn't save the sale." }, 500);
  }
  const c = b.costs ?? {};
  await db.from("sale_costs").insert({
    sale_id: row.id, product_cost: n(c.product_cost), sauna_cost: n(c.sauna_cost), warehouse_shipping: n(c.warehouse_shipping),
    delivery_cost: n(c.delivery_cost), other_costs: n(c.other_costs), notes: str(c.notes), updated_by: me.user.id,
  });
  await logEvent(row.id, "recorded_past", me.user.id);
  return jsonAuth(req, { ok: true, id: row.id, number: row.number });
}

// ---- lead-assign ----
// POST {customer_id, user_id|null}  Admins. Hands a customer or lead to a salesperson (or back to "unassigned").
// Salespeople only ever see customers assigned to them, so this is what gives them access. Emails the new owner.
async function route_lead_assign(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || me.profile.role !== "admin") return jsonAuth(req, { error: "Only an admin can assign leads." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: c } = await db.from("customers").select("id, name, email, cell, city_pc, notes, created_by").eq("id", String(b.customer_id ?? "")).maybeSingle();
  if (!c) return jsonAuth(req, { error: "Customer not found." }, 404);
  let owner: { id: string; email: string; full_name: string | null; role: string } | null = null;
  if (b.user_id) {
    const { data: p } = await db.from("profiles").select("id, email, full_name, role, active").eq("id", String(b.user_id)).maybeSingle();
    if (!p || !p.active || !["admin", "staff"].includes(p.role)) return jsonAuth(req, { error: "Choose an active team member." }, 400);
    owner = p;
  }
  const { error } = await db.from("customers").update({ created_by: owner ? owner.id : null, updated_at: new Date().toISOString() }).eq("id", c.id);
  if (error) return jsonAuth(req, { error: "Couldn't assign this lead." }, 500);
  if (owner && owner.id !== me.user.id && owner.email) {
    const who = me.profile.full_name || me.profile.email;
    try {
      await sendEmail({
        from: NOAH_FROM, to: owner.email, reply_to: NOAH_REPLY, subject: `New lead for you: ${c.name}`,
        html: emailShell({ team: true, preheader: `${who} assigned ${c.name} to you.`, body:
          `<p>Hi ${escapeHtml(firstNameOf(owner.full_name || owner.email))},</p>
<p>${escapeHtml(who)} has assigned <b>${escapeHtml(c.name)}</b> to you. They're now on your Customers tab in the staff portal.</p>
<table style="font-size:15px;border-collapse:collapse;margin:8px 0 16px">
<tr><td style="padding:4px 12px 4px 0;color:${MUTED}">Cell</td><td>${escapeHtml(c.cell ?? "not given")}</td></tr>
<tr><td style="padding:4px 12px 4px 0;color:${MUTED}">Email</td><td>${escapeHtml(c.email ?? "not given")}</td></tr>
<tr><td style="padding:4px 12px 4px 0;color:${MUTED}">Area</td><td>${escapeHtml(c.city_pc ?? "not given")}</td></tr>
</table>
${c.notes ? `<p style="white-space:pre-line;background:#f5f5f7;border-radius:12px;padding:14px 16px;font-size:14px">${escapeHtml(String(c.notes).slice(0, 3000))}</p>` : ""}
${button(`${SITE_URL}/staff/#cust-${c.id}`, "Open them in the staff portal")}
<p style="color:${MUTED};font-size:14px">Call them at the time they asked for, listen first, and help them find the tub that fits how they'll use it. That's how we earn customers for life.</p>` }),
      });
    } catch (e) { console.error("assign email", e); }
  }
  return jsonAuth(req, { ok: true });
}

// ---- sale-delete ----
// POST {sale_ids: string[]}  Admins only. Removes the sales, their history, signed agreements and photos.
// The customer stays (as a lead) and QuickBooks is left alone: invoices and payments stay in the books.
async function route_sale_delete(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || me.profile.role !== "admin") return jsonAuth(req, { error: "Only an admin can delete a sale." }, 403);
  const b = await req.json().catch(() => ({}));
  const ids = (Array.isArray(b.sale_ids) ? b.sale_ids : [b.sale_id]).map((x: unknown) => String(x ?? "")).filter(Boolean).slice(0, 200);
  if (!ids.length) return jsonAuth(req, { error: "Choose at least one sale." }, 400);
  const db = admin();
  const { data: sales } = await db.from("sales").select("id, number").in("id", ids);
  if (!sales?.length) return jsonAuth(req, { error: "Those sales weren't found." }, 404);
  for (const s of sales) {
    const { data: files } = await db.storage.from("agreements").list(s.id, { limit: 100 });
    if (files?.length) await db.storage.from("agreements").remove(files.map((f) => `${s.id}/${f.name}`));
  }
  // Signed sales are locked against edits, so this runs with the server's own key. History rows go with them.
  const del = await db.from("sales").delete().in("id", sales.map((s) => s.id));
  if (del.error) return jsonAuth(req, { error: "Couldn't delete those sales." }, 500);
  console.log("sales deleted", sales.map((s) => s.number).join(","), "by", me.user.id);
  return jsonAuth(req, { ok: true, deleted: sales.length });
}

// ---- agreement-pdf ----
// POST {sale_id}  Returns a short-lived download link for the signed agreement, if the caller is allowed to see that sale.

async function route_agreement_pdf(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in." }, 401);
  const b = await req.json().catch(() => ({}));
  // Uses the caller's own permissions: if they can't see the sale, this returns nothing.
  const { data: sale } = await me.userDb.from("sales").select("id, agreement_pdf_path").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!sale?.agreement_pdf_path) return jsonAuth(req, { error: "No signed agreement yet." }, 404);
  const { data } = await admin().storage.from("agreements").createSignedUrl(sale.agreement_pdf_path, 300, { download: true });
  return jsonAuth(req, { url: data?.signedUrl });
}


// ---- QuickBooks (admins) ----
async function adminOnly(req: Request) {
  const me = await caller(req);
  return me && me.profile.role === "admin" ? me : null;
}
// Admins who still have this room (Dec 10, 2026: an admin can have rooms like Financials or Team taken away).
async function adminWith(req: Request, key: string) {
  const me = await adminOnly(req);
  return me && hasMenu(me, key) ? me : null;
}

// ---- Menu access: what each person can open in the staff portal (profiles.menus, NULL = role default) ----
// Keep in step with MENUS in assets/js/staff.js and has_menu() in 028_team_access.sql.
const ALL_MENUS = ["customers", "sales", "new", "deliveries", "service", "resources", "ads", "adresults", "noah", "marketplace", "money", "products", "team"];
const MENU_DEFAULTS: Record<string, string[]> = {
  admin: ALL_MENUS,
  staff: ["customers", "sales", "new", "deliveries", "service", "resources"],
  delivery: ["deliveries", "resources"],
};
// What each role can be given. Financials, Products and Team stay admin only (true costs, team settings).
const MENU_ALLOWED: Record<string, string[]> = {
  admin: ALL_MENUS,
  staff: ["customers", "sales", "new", "deliveries", "service", "resources", "ads", "adresults", "noah", "marketplace"],
  delivery: ["deliveries", "service", "resources"],
};
// deno-lint-ignore no-explicit-any
function menusOf(p: any): string[] {
  const allowed = MENU_ALLOWED[p?.role] ?? [];
  return (p?.menus ?? MENU_DEFAULTS[p?.role] ?? []).filter((k: string) => allowed.includes(k));
}
// deno-lint-ignore no-explicit-any
function hasMenu(me: any, key: string) {
  return !!me && menusOf(me.profile).includes(key);
}
async function menuOnly(req: Request, key: string) {
  const me = await caller(req);
  return hasMenu(me, key) ? me : null;
}

const ROLE_LABEL: Record<string, string> = { admin: "Admin", staff: "Salesperson", delivery: "Delivery team" };
const MENU_LABEL: Record<string, string> = {
  customers: "Customers", sales: "Sales", new: "New sale", deliveries: "Deliveries", service: "Service", resources: "Documents",
  ads: "Ad studio", adresults: "Ad results", noah: "Noah", marketplace: "Marketplace kit", money: "Financials", products: "Products", team: "Team",
};
const NOTIFY_LABEL: Record<string, string> = {
  leads: "New leads, Noah handoffs and online orders", sales: "Agreements signed and payments", delivery: "Delivery updates (crew accepted, delivered, access photos)",
  service: "Service requests", digest: "Morning email: today and tomorrow", ads: "Ad report, 7:30 am and 7:30 pm", reviews: "Delivery ratings",
};
// deno-lint-ignore no-explicit-any
function cleanAccess(role: string, b: any) {
  const menus = Array.isArray(b.menus) ? [...new Set((b.menus as unknown[]).map(String).filter((k) => (MENU_ALLOWED[role] ?? []).includes(k)))] : null;
  const notify = Array.isArray(b.notify) ? [...new Set((b.notify as unknown[]).map(String).filter((k) => (NOTIFY_ALLOWED[role] ?? []).includes(k)))] : null;
  return { menus, notify };
}
// What a person can open and which emails they get, in plain words (Team page, welcome email, their own front hall).
// deno-lint-ignore no-explicit-any
function accessSummary(p: any) {
  return { role: ROLE_LABEL[p.role] ?? p.role, rooms: menusOf(p).map((k) => MENU_LABEL[k]).filter(Boolean), emails: notifyOf(p).map((k) => NOTIFY_LABEL[k]).filter(Boolean) };
}
// deno-lint-ignore no-explicit-any
function accessHtml(p: any) {
  const a = accessSummary(p);
  const li = (xs: string[]) => xs.length ? `<ul style="padding-left:20px;margin:6px 0 14px">${xs.map((x) => `<li style="margin-bottom:4px">${escapeHtml(x)}</li>`).join("")}</ul>` : `<p style="color:${MUTED}">None for now.</p>`;
  return `<p style="margin-bottom:2px"><b>What you can open in the portal</b></p>${li(a.rooms)}<p style="margin-bottom:2px"><b>Emails you'll get</b></p>${li(a.emails)}`;
}
// There must always be an active admin who can open Team, or nobody could fix access again.
async function teamKeepers(exceptId: string) {
  const { data } = await admin().from("profiles").select("id, role, active, menus").eq("role", "admin").eq("active", true).neq("id", exceptId);
  return (data ?? []).filter((p) => menusOf(p).includes("team")).length;
}

// POST {user_id, role?, menus?: string[]|null, notify?: string[]|null, active?: boolean}
// Change what someone can open, the emails they get, their role, or take them off the team (Dec 10, 2026, Shaun).
async function route_team_update(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await adminWith(req, "team");
  if (!me) return jsonAuth(req, { error: "Only an admin with Team access can change the team." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: p } = await db.from("profiles").select("*").eq("id", String(b.user_id ?? "")).maybeSingle();
  if (!p || !["admin", "staff", "delivery"].includes(p.role)) return jsonAuth(req, { error: "Team member not found." }, 404);
  const self = p.id === me.user.id;
  if (b.resend) {
    if (!p.active) return jsonAuth(req, { error: "Add them back first." }, 400);
    await sendWelcome(p.id, p.email, p.full_name || p.email, p.role, p);
    await teamLog(me.user.id, p.id, "sent the welcome and create-a-password email again");
    return jsonAuth(req, { ok: true, resent: true });
  }
  const role = ["admin", "staff", "delivery"].includes(b.role) ? b.role : p.role;
  // deno-lint-ignore no-explicit-any
  const patch: Record<string, any> = { role };
  if ("menus" in b) patch.menus = b.menus === null ? null : cleanAccess(role, b).menus;
  else if (role !== p.role) patch.menus = null;
  if ("notify" in b) patch.notify = b.notify === null ? null : cleanAccess(role, b).notify;
  else if (role !== p.role) patch.notify = null;
  if (typeof b.active === "boolean") { patch.active = b.active; patch.removed_at = b.active ? null : new Date().toISOString(); }
  const after = { ...p, ...patch };
  if (self && (after.role !== "admin" || !after.active || !menusOf(after).includes("team"))) return jsonAuth(req, { error: "You can't take your own admin or Team access away. Ask another admin." }, 400);
  if (p.role === "admin" && (after.role !== "admin" || !after.active || !menusOf(after).includes("team")) && menusOf(p).includes("team") && !(await teamKeepers(p.id)))
    return jsonAuth(req, { error: "Someone has to be able to open Team. Give another admin Team access first." }, 400);
  const { error } = await db.from("profiles").update(patch).eq("id", p.id);
  if (error) return jsonAuth(req, { error: "Couldn't save that. Please try again." }, 500);
  // Hand their customers and unsigned deals to someone else (signed deals keep their salesperson, so commission stays put).
  let moved = "";
  if (patch.active === false) {
    const to = String(b.handover_to ?? "");
    if (to && to !== p.id) {
      const { data: t } = await db.from("profiles").select("id, full_name, email, role, active").eq("id", to).maybeSingle();
      if (t?.active && ["admin", "staff"].includes(t.role)) {
        const { count: nc } = await db.from("customers").update({ created_by: t.id }, { count: "exact" }).eq("created_by", p.id);
        const { count: ns } = await db.from("sales").update({ salesperson_id: t.id }, { count: "exact" }).eq("salesperson_id", p.id).in("status", ["draft", "awaiting_customer"]);
        moved = `${nc ?? 0} customer${nc === 1 ? "" : "s"} and ${ns ?? 0} unsigned deal${ns === 1 ? "" : "s"} handed to ${t.full_name || t.email}`;
      }
    }
    if (p.role === "delivery") {
      const { count: nd } = await db.from("sales").update({ delivery_team_id: null, crew_accepted_at: null }, { count: "exact" }).eq("delivery_team_id", p.id).in("status", ["signed", "deposit_paid", "delivery_scheduled"]);
      if (nd) moved = `${nd} upcoming deliver${nd === 1 ? "y" : "ies"} unassigned, so you can give them to another crew`;
    }
  }
  await teamLog(me.user.id, p.id, describeChange(p, after, moved));
  return jsonAuth(req, { ok: true, access: accessSummary(after), moved });
}

// A plain line for the Team history: what changed for this person.
// deno-lint-ignore no-explicit-any
function describeChange(before: any, after: any, extra = "") {
  const out: string[] = [];
  if (before.active && !after.active) out.push("removed from the team");
  if (!before.active && after.active) out.push("added back to the team");
  if (before.role !== after.role) out.push(`role ${ROLE_LABEL[before.role] ?? before.role} to ${ROLE_LABEL[after.role] ?? after.role}`);
  const diff = (a: string[], b: string[], names: Record<string, string>, what: string) => {
    const add = b.filter((k) => !a.includes(k)).map((k) => names[k] ?? k), rem = a.filter((k) => !b.includes(k)).map((k) => names[k] ?? k);
    if (add.length) out.push(`${what} added: ${add.join(", ")}`);
    if (rem.length) out.push(`${what} taken away: ${rem.join(", ")}`);
  };
  if (before.role === after.role) {
    diff(menusOf(before), menusOf(after), MENU_LABEL, "can open");
    diff(notifyOf(before), notifyOf(after), NOTIFY_LABEL, "emails");
  }
  if (extra) out.push(extra);
  return out.join("; ") || "saved with no changes";
}
async function teamLog(byId: string, userId: string, what: string) {
  try { await admin().from("team_log").insert({ by_id: byId, user_id: userId, what: what.slice(0, 1000) }); } catch (e) { console.error("team log", e); }
}

// GET  The last 60 changes on the Team page, newest first.
async function route_team_log(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await adminWith(req, "team");
  if (!me) return jsonAuth(req, { error: "Admins only." }, 403);
  const db = admin();
  const { data: rows } = await db.from("team_log").select("at, by_id, user_id, what").order("at", { ascending: false }).limit(60);
  const ids = [...new Set((rows ?? []).flatMap((r) => [r.by_id, r.user_id]).filter(Boolean))];
  const { data: ps } = ids.length ? await db.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
  const name = (id: string | null) => { const x = (ps ?? []).find((p) => p.id === id); return x ? (x.full_name || x.email) : "Someone"; };
  return jsonAuth(req, { log: (rows ?? []).map((r) => ({ at: r.at, by: name(r.by_id), who: name(r.user_id), what: r.what })) });
}

// POST {}  The commission sheet PDF (Dec 10, 2026, Shaun), built fresh from Products so it always matches the deal builder.
// Sales team and admins only. Shows the salesperson's cost (true cost + pad), never the true cost or the lowest price.
async function route_commission_sheet(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || !["admin", "staff"].includes(me.profile.role)) return jsonAuth(req, { error: "The commission sheet is for the sales team." }, 403);
  const db = admin();
  const [{ data: rows }, { data: adds }, { data: pctRow }] = await Promise.all([
    db.from("product_costs").select("model, cost, pad, msrp, sale_price, product_type, product_lines(name, pad, sort)"),
    db.from("addons").select("name, cost, pad, sale_price, offered, sort").eq("offered", true).order("sort"),
    db.from("settings").select("v").eq("k", "commission_pct").maybeSingle(),
  ]);
  const pct = Number(pctRow?.v ?? 25) || 25;
  // deno-lint-ignore no-explicit-any
  // Effective pad: the model's own pad (swim spas, Dec 10, 2026), else the line's. Swim spas (and any other
  // non-hot-tub model) join the sheet once they have a pad (Shaun, Dec 10, 2026).
  // deno-lint-ignore no-explicit-any
  const padOf = (r: any) => Number(r.pad ?? r.product_lines?.pad ?? 0);
  // deno-lint-ignore no-explicit-any
  const tubs = (rows ?? []).filter((r: any) => r.cost != null && (r.product_type === "hot_tub" || padOf(r) > 0)).map((r: any) => ({
    line: r.product_lines?.name ?? "Other", sort: r.product_lines?.sort ?? 999, model: r.model,
    your_cost: Number(r.cost) + padOf(r), msrp: r.msrp == null ? null : Number(r.msrp), zen: r.sale_price == null ? null : Number(r.sale_price),
  })).sort((a, b) => a.sort - b.sort || String(a.model).localeCompare(String(b.model)));
  const addons = (adds ?? []).map((a) => ({ name: a.name, your_cost: Number(a.cost) + Number(a.pad ?? 0), price: a.sale_price == null ? null : Number(a.sale_price) }));
  const asOf = new Date().toLocaleDateString("en-CA", { timeZone: TZ, month: "long", day: "numeric", year: "numeric" });
  const bytes = await buildCommissionPdf({ tubs, addons, pct, who: me.profile.full_name || me.profile.email, asOf, included: addons.map((a) => a.name) });
  const name = `AquaZen Commission Sheet ${new Date().toISOString().slice(0, 10)}.pdf`;
  // A real https link (private bucket, signed for 10 minutes) works in every phone browser, including in-app ones
  // like the Google app, where a PDF built on the page (blob) won't open.
  const path = `commission/${me.user.id}.pdf`;
  const up = await db.storage.from("documents").upload(path, bytes, { contentType: "application/pdf", upsert: true });
  if (up.error) return jsonAuth(req, { pdf: toBase64(bytes), name });
  const [o, d] = await Promise.all([
    db.storage.from("documents").createSignedUrl(path, 600),
    db.storage.from("documents").createSignedUrl(path, 600, { download: name }),
  ]);
  return jsonAuth(req, { name, url: o.data?.signedUrl, download_url: d.data?.signedUrl, pdf: o.data?.signedUrl ? undefined : toBase64(bytes) });
}

// GET  The signed-in person's own access, for "What you can open" on their front hall.
async function route_my_access(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || !["admin", "staff", "delivery"].includes(me.profile.role)) return jsonAuth(req, { error: "Please sign in." }, 401);
  return jsonAuth(req, accessSummary(me.profile));
}

// POST {user_id, menus: string[] | null}  Older Menus button; kept so an open page still works.
async function route_team_menus(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await adminWith(req, "team");
  if (!me) return jsonAuth(req, { error: "Only an admin can change what people see." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: p } = await db.from("profiles").select("id, role").eq("id", String(b.user_id ?? "")).maybeSingle();
  if (!p || !MENU_ALLOWED[p.role]) return jsonAuth(req, { error: "Team member not found." }, 400);
  const menus = b.menus === null ? null : cleanAccess(p.role, b).menus;
  const { error } = await db.from("profiles").update({ menus }).eq("id", p.id);
  if (error) return jsonAuth(req, { error: "Couldn't save that. Please try again." }, 500);
  return jsonAuth(req, { ok: true, menus });
}

async function route_qb_status(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await adminOnly(req);
  if (!me) return jsonAuth(req, { error: "Admins only." }, 403);
  if (!qbConfigured()) return jsonAuth(req, { configured: false, connected: false });
  const st = await qbStatus();
  const db = admin();
  const item = (await db.rpc("setting_get", { k: "qb_deposit_item_id" })).data;
  const tax = (await db.rpc("setting_get", { k: "qb_deposit_tax_code_id" })).data;
  let lists = null, listError = null;
  if (st.connected) { try { lists = await qbLists(); } catch (e) { listError = String((e as Error).message); } }
  return jsonAuth(req, { configured: true, ...st, item_id: item, tax_code_id: tax, lists, list_error: listError });
}

async function route_qb_connect(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await adminOnly(req);
  if (!me) return jsonAuth(req, { error: "Admins only." }, 403);
  if (!qbConfigured()) return jsonAuth(req, { error: "Add QB_CLIENT_ID and QB_CLIENT_SECRET in Supabase first." }, 400);
  const { data: state } = await admin().rpc("qb_state_new", { uid: me.user.id });
  return jsonAuth(req, { url: qbAuthUrl(state) });
}

async function route_qb_callback(req: Request): Promise<Response> {
  const q = new URL(req.url).searchParams;
  const back = (s: string) => new Response(null, { status: 302, headers: { Location: `${SITE_URL}/staff/?qb=${s}#team` } });
  if (q.get("error")) return back("cancelled");
  const { data: uid } = await admin().rpc("qb_state_take", { s: q.get("state") ?? "" });
  if (!uid || !q.get("code") || !q.get("realmId")) return back("failed");
  try { await qbExchange(q.get("code")!, q.get("realmId")!, uid); return back("connected"); }
  catch (e) { console.error(e); return back("failed"); }
}

async function route_qb_settings(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await adminOnly(req);
  if (!me) return jsonAuth(req, { error: "Admins only." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  if (b.disconnect) { await qbDisconnect(); return jsonAuth(req, { ok: true }); }
  if (b.create_item) {
    const r = await ensureSaleItem();
    await db.rpc("setting_put", { k: "qb_deposit_item_id", v: r.id });
    return jsonAuth(req, { ok: true, item_id: r.id, account: r.account });
  }
  if (b.item_id !== undefined) await db.rpc("setting_put", { k: "qb_deposit_item_id", v: String(b.item_id ?? "") });
  if (b.tax_code_id !== undefined) await db.rpc("setting_put", { k: "qb_deposit_tax_code_id", v: String(b.tax_code_id ?? "") });
  return jsonAuth(req, { ok: true });
}

// Staff: create (or re-create) the deposit invoice for a signed sale and email the pay link.
async function route_qb_invoice(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || !["admin", "staff"].includes(me.profile.role)) return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const b = await req.json().catch(() => ({}));
  const { data: visible } = await me.userDb.from("sales").select("id").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!visible) return jsonAuth(req, { error: "Sale not found." }, 404);
  const db = admin();
  const { data: sale } = await db.from("sales").select("*, customers(*)").eq("id", visible.id).single();
  if (sale.status !== "signed") return jsonAuth(req, { error: "The invoice is only created after the customer signs." }, 409);
  let r = sale.qb_deposit_invoice_id ? { invoiceId: sale.qb_deposit_invoice_id, link: sale.qb_invoice_link } : null;
  if (!r) r = await createDepositInvoice(sale, sale.customers);
  if (!r) return jsonAuth(req, { error: "This sale has no deposit." }, 400);
  await logEvent(sale.id, "qb_invoice_created", me.user.id, { invoice: r.invoiceId });
  if (b.email_customer && r.link) {
    const c = sale.customers;
    await sendEmail({
      from: FROM, to: c.email, reply_to: REPLY_TO, subject: `Lock in your Zen: your ${payTerms(sale).noun} for agreement #${sale.number}`,
      html: emailShell({ preheader: `Pay your ${payTerms(sale).noun} securely online.`, body:
        `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p>${payWhy(sale, r.link)}<p style="color:${MUTED}">Questions? Call or text me at 236-304-4424.</p><p>Shaun</p>` }),
    });
    await logEvent(sale.id, "pay_link_emailed", me.user.id, { to: c.email });
  }
  return jsonAuth(req, { ok: true, link: r.link });
}

// ---- qb-balance-invoice ----
// POST {sale_id, email_customer}  Staff. Creates the balance invoice once the deposit is in, and emails the pay link.
async function route_qb_balance_invoice(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const b = await req.json().catch(() => ({}));
  const r0 = await staffSale(req, String(b.sale_id ?? ""));
  if (r0.err) return r0.err;
  const { me, sale } = r0;
  if (!["deposit_paid", "delivery_scheduled", "delivered"].includes(sale.status)) return jsonAuth(req, { error: "The balance invoice comes after the deposit is paid." }, 409);
  if (sale.balance_paid_at) return jsonAuth(req, { error: "The balance is already marked paid." }, 409);
  let r = sale.qb_balance_invoice_id ? { invoiceId: sale.qb_balance_invoice_id, link: sale.qb_balance_link } : null;
  if (!r) r = await createBalanceInvoice(sale, sale.customers);
  if (!r) return jsonAuth(req, { error: "This sale has no balance left to pay." }, 400);
  await logEvent(sale.id, "qb_balance_invoice_created", me!.user.id, { invoice: r.invoiceId });
  if (b.email_customer && r.link) {
    const c = sale.customers;
    const p = payTerms(sale);
    await sendEmail({
      from: FROM, to: c.email, reply_to: REPLY_TO, subject: `Your balance, then your Zen is on its way (agreement #${sale.number})`,
      html: emailShell({ preheader: "Pay your balance securely online before delivery.", body:
        `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p>
<p>Your ${escapeHtml(productWhat(sale))} is getting close. Your remaining balance is <b>${money(sale.balance)}</b>. Paying it two weeks before delivery means delivery day is simple, with nothing to sort out at the door.</p>
${sale.delivery_window ? `<p>Your delivery window: <b>${escapeHtml(windowLabel(sale.delivery_window))}</b>.</p>` : ""}
<p>You can pay securely online ${p.how} through QuickBooks:</p>${button(r.link, "Pay my balance")}
<p style="color:${MUTED}">Questions? Call or text me at 236-304-4424.</p><p>Shaun</p>` }),
    });
    await logEvent(sale.id, "balance_link_emailed", me!.user.id, { to: c.email });
  }
  return jsonAuth(req, { ok: true, link: r.link });
}

// QuickBooks never tells us a card was declined, but it does tell us the customer opened the pay page.
// Opened and still unpaid an hour later almost always means declined (large purchases often are) or abandoned.
// So, once per invoice, we send the customer a gentle note on how to fix it, and tell the salesperson and admins.
// Customers whose payment goes through never see any of this.
const NUDGE_AFTER_MS = 60 * 60 * 1000;
// deno-lint-ignore no-explicit-any
async function nudgeIfStuck(sale: any, invoiceId: string, link: string | null, amount: number, noun: string) {
  const db = admin();
  const { data: evs } = await db.from("sale_events").select("kind, at").eq("sale_id", sale.id)
    .in("kind", ["pay_page_viewed", "payment_nudge_sent"]).eq("detail->>invoice", invoiceId);
  if ((evs ?? []).some((e) => e.kind === "payment_nudge_sent")) return;
  const seen = (evs ?? []).find((e) => e.kind === "pay_page_viewed");
  if (!seen) { await logEvent(sale.id, "pay_page_viewed", null, { invoice: invoiceId }); return; }
  if (Date.now() - new Date(seen.at).getTime() < NUDGE_AFTER_MS || !link) return;
  await logEvent(sale.id, "payment_nudge_sent", null, { invoice: invoiceId });
  const c = sale.customers;
  try {
    await sendEmail({
      from: FROM, to: c.email, reply_to: REPLY_TO, subject: `A quick note about your ${noun} for agreement #${sale.number}`,
      html: emailShell({ preheader: `Your ${money(amount)} ${noun} hasn't come through yet. Here's the easy fix.`, body:
        `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p>
<p>It looks like your ${noun} of ${money(amount)} hasn't come through yet.</p>
<p>If your card was declined, that's very common with a purchase this size. Card companies often hold a larger payment than usual to protect you from fraud. A quick call to the number on the back of your card to approve it sorts it out, and then you can pay with the same button below.</p>
${button(link, `Pay my ${noun}`)}
<p style="color:${MUTED}">If you just haven't got to it yet, it takes about a minute, and it locks in your delivery. Questions? Call or text me at 236-304-4424.</p><p>Shaun</p>` }),
    });
  } catch (e) { console.error("nudge customer", sale.number, e); }
  try {
    const to = await staffEmails("sales", sale.salesperson_id);
    if (to.length) await sendEmail({ from: NOAH_FROM, reply_to: NOAH_REPLY, to, subject: `Payment not in yet: agreement #${sale.number}, ${c.name}`,
      html: emailShell({ team: true, preheader: `${c.name} opened the pay page over an hour ago but hasn't paid.`, body:
        `<p>${escapeHtml(c.name)} opened the pay page for their ${money(amount)} ${noun} on agreement #${sale.number} over an hour ago, but QuickBooks hasn't received it. Their card may have been declined, which is common on a purchase this size.</p>
<p>We've sent them a friendly note: call their card company to approve it, then use the same pay button. A quick call from you usually helps too.</p>${button(`${SITE_URL}/staff/#sale-${sale.id}`, "Open in staff portal")}` }) });
  } catch (e) { console.error("nudge staff", sale.number, e); }
}

// The deposit (or full payment) is in: move the sale on, thank the customer, tell the salesperson and admins.
// Used by QuickBooks sync (older sales) and by Stripe card payments. Safe to call twice: only the first moves the sale.
// deno-lint-ignore no-explicit-any
async function markDepositPaid(sale: any, detail: Record<string, unknown>) {
  const db = admin();
  const now = new Date().toISOString();
  const { data: moved } = await db.from("sales").update({ status: "deposit_paid", deposit_paid_at: now }).eq("id", sale.id).eq("status", "signed").select("id");
  if (!moved?.length) return false;
  await logEvent(sale.id, "deposit_paid", null, detail);
  const c = sale.customers;
  const what = productWhat(sale);
  const portal = await loginLink(c.email, "/portal/");
  const pt = payTerms(sale);
  try {
    await sendEmail({
      from: FROM, to: c.email, reply_to: REPLY_TO, subject: `${pt.received}. Your Zen is on order.`,
      html: emailShell({ preheader: "Thank you. Here's what happens next.", body:
        `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p><p>Thank you, we've received your ${money(sale.deposit)} ${pt.full ? "payment. You're paid in full, and your" : "deposit. Your"} ${escapeHtml(what)} is now on order with ${escapeHtml(productMaker(sale))}.</p>
${h("What to do while you wait")}
<p>This is the perfect time to get your spot ready: a solid, level base, a clear path to the backyard, and a plan for the power. Our electrical partner can wire it before or after delivery (we recommend after, so they only come once). Call or text 778-229-2560. Having these done before your ${productNoun(sale)} arrives is what makes delivery day quick and easy, and it protects your warranty.</p>
${sale.delivery_window ? `<p>Your delivery window: <b>${escapeHtml(windowLabel(sale.delivery_window))}</b>.</p>` : ""}
${button(portal, "Open my portal")}
<p style="color:${MUTED}">I'll be in touch to set the exact delivery day.${pt.full ? "" : ` Your remaining balance of ${money(sale.balance)} is due two weeks before delivery.`} Questions any time? Call or text me at 236-304-4424.</p><p>Shaun</p>` }),
    });
  } catch (e) { console.error("paid email customer", sale.number, e); }
  try {
    const to = await staffEmails("sales", sale.salesperson_id);
    const webOrder = !sale.rep_signature_path && sale.rep_name === "AquaZen";
    if (to.length) await sendEmail({ from: NOAH_FROM, reply_to: NOAH_REPLY, to, subject: `${pt.full ? "Paid in full" : "Deposit paid"}: agreement #${sale.number}, ${c.name}${webOrder ? ". Secure it, then countersign" : ""}`,
      html: emailShell({ team: true, preheader: `${pt.received}.`, body: `<p>${escapeHtml(c.name)} paid ${pt.full ? "in full" : "the deposit"} (${money(sale.deposit)}) on agreement #${sale.number}. Time to place the order with AquaSolus.</p>${webOrder ? `<p style="background:#fffaf0;border:2px solid #f0bf33;border-radius:10px;padding:12px 14px"><b>Online order: your turn.</b> Secure their ${escapeHtml(sale.tub_model || "hot tub")}${sale.shell_colour ? ` in ${escapeHtml(sale.shell_colour)}` : ""} with AquaSolus, then open the order and countersign. They'll get the agreement signed by both of you and an email that their hot tub is ordered and theirs.</p>` : ""}${button(`${SITE_URL}/staff/#sale-${sale.id}`, webOrder ? "Open and countersign" : "Open in staff portal")}` }) });
  } catch (e) { console.error("paid email staff", sale.number, e); }
  return true;
}

// The balance is in: record it, thank the customer and tell the admins. Safe to call twice.
// deno-lint-ignore no-explicit-any
async function markBalancePaid(sale: any, detail: Record<string, unknown>) {
  const db = admin();
  const { data: moved } = await db.from("sales").update({ balance_paid_at: new Date().toISOString() }).eq("id", sale.id).is("balance_paid_at", null).select("id");
  if (!moved?.length) return false;
  await logEvent(sale.id, "balance_paid", null, detail);
  const c = sale.customers;
  try {
    await sendEmail({
      from: FROM, to: c.email, reply_to: REPLY_TO, subject: `Paid in full. Your Zen is almost home, ${firstNameOf(c.name)}.`,
      html: emailShell({ preheader: "Your balance is paid. All that's left is delivery day.", body:
        `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p><p>Thank you, we've received your balance of ${money(sale.balance)}. Your ${escapeHtml(productWhat(sale))} is paid in full, so delivery day is just about getting it in place and getting you into your first Zen Time.</p>
${sale.delivery_window ? `<p>Your delivery window: <b>${escapeHtml(windowLabel(sale.delivery_window))}</b>. I'll call you to set the exact day.</p>` : ""}
<p style="color:${MUTED}">Questions any time? Call or text me at 236-304-4424.</p><p>Shaun</p>` }),
    });
  } catch (e) { console.error("balance email customer", sale.number, e); }
  try {
    const to = await staffEmails("sales", null);
    if (to.length) await sendEmail({ from: NOAH_FROM, reply_to: NOAH_REPLY, to, subject: `Balance paid: agreement #${sale.number}, ${c.name}`,
      html: emailShell({ team: true, preheader: "Balance received.", body: `<p>${escapeHtml(c.name)} paid the balance (${money(sale.balance)}) on agreement #${sale.number}. Paid in full.</p>${button(`${SITE_URL}/staff/#sale-${sale.id}`, "Open in staff portal")}` }) });
  } catch (e) { console.error("balance email staff", sale.number, e); }
  return true;
}

// ---- Stripe card payments ----
// Each sale has a /pay/?t=<pay_token> page. What it charges is worked out here from the sale, never sent by the browser:
// the deposit (or full payment) while the sale is signed, then the balance once the deposit is in.
// deno-lint-ignore no-explicit-any
function amountDue(sale: any): { kind: "deposit" | "balance"; amount: number } | null {
  if (sale.status === "signed" && !sale.deposit_paid_at && Number(sale.deposit) > 0) return { kind: "deposit", amount: Number(sale.deposit) };
  if (["deposit_paid", "delivery_scheduled", "delivered"].includes(sale.status) && !sale.balance_paid_at && Number(sale.balance) > 0 && sale.balance_method === "before_delivery")
    return { kind: "balance", amount: Number(sale.balance) };
  return null;
}

// The sale's pay page link, creating its token the first time.
// deno-lint-ignore no-explicit-any
async function payLinkFor(sale: any): Promise<string> {
  let tok = sale.pay_token;
  if (!tok) {
    tok = crypto.randomUUID();
    const { data } = await admin().from("sales").update({ pay_token: tok }).eq("id", sale.id).is("pay_token", null).select("pay_token");
    if (!data?.length) {
      const { data: again } = await admin().from("sales").select("pay_token").eq("id", sale.id).single();
      tok = again?.pay_token;
    }
    sale.pay_token = tok;
  }
  return `${SITE_URL}/pay/?t=${tok}`;
}

// GET ?t=  what's owing (for the pay page).
// POST {t, action: "start"}  opens a Stripe Checkout page for it and returns its url.
// POST {t, action: "confirm", session_id}  after Stripe sends them back: checks the payment with Stripe and marks it paid.
// The stripe-webhook route does the same confirm, so a payment counts even if they close the tab before coming back.
async function route_pay(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const db = admin();
  const loadSale = async (t: string) => {
    if (!/^[0-9a-f-]{36}$/i.test(t)) return null;
    const { data } = await db.from("sales").select("*, customers(*)").eq("pay_token", t).neq("status", "cancelled").maybeSingle();
    return data;
  };
  if (req.method === "GET") {
    const sale = await loadSale(new URL(req.url).searchParams.get("t") ?? "");
    if (!sale) return json(req, { error: "This payment link isn't valid. Call or text Shaun at 236-304-4424." }, 404);
    const due = amountDue(sale), pt = payTerms(sale);
    return json(req, {
      number: sale.number, first_name: firstNameOf(sale.customers?.name ?? ""), what: productWhat(sale),
      due: due ? { kind: due.kind, amount: due.amount, label: due.kind === "balance" ? "your balance" : pt.full ? "your payment in full" : "your deposit" } : null,
      deposit_paid: !!sale.deposit_paid_at, balance_paid: !!sale.balance_paid_at, total: Number(sale.total),
    });
  }
  const b = await req.json().catch(() => ({}));
  const sale = await loadSale(String(b.t ?? ""));
  if (!sale) return json(req, { error: "This payment link isn't valid. Call or text Shaun at 236-304-4424." }, 404);
  const action = String(b.action ?? "");

  if (action === "start") {
    const due = amountDue(sale);
    if (!due) return json(req, { error: "There's nothing to pay on this agreement right now.", nothing_due: true }, 409);
    try {
      const pt = payTerms(sale), what = productWhat(sale);
      const label = due.kind === "balance" ? "Balance" : pt.full ? "Payment in full" : "Deposit";
      const back = `${SITE_URL}/pay/?t=${sale.pay_token}`;
      const s = await startCheckout({
        amount: due.amount, email: sale.customers?.email || undefined,
        name: `${label}: ${what}`, description: `AquaZen agreement #${sale.number}, ${label.toLowerCase()} for your ${what}`,
        successUrl: `${back}&s={CHECKOUT_SESSION_ID}`, cancelUrl: back,
        metadata: { sale_id: String(sale.id), kind: due.kind, agreement: String(sale.number) },
      });
      await db.from("payment_sessions").insert({ sale_id: sale.id, kind: due.kind, amount: due.amount, checkout_token: s.id, secret_token: "stripe" });
      await logEvent(sale.id, "pay_started", null, { kind: due.kind, amount: due.amount });
      return json(req, { url: s.url, amount: due.amount, kind: due.kind });
    } catch (e) {
      console.error("pay start", sale.number, e);
      return json(req, { error: "We couldn't open the secure payment page. Please try again in a minute, or call or text Shaun at 236-304-4424." }, 502);
    }
  }

  if (action === "confirm") {
    const r = await settleStripe(String(b.session_id ?? ""), sale.id);
    if (r.ok) return json(req, { ok: true, already: r.already, kind: r.kind, amount: r.amount });
    return json(req, { error: r.error }, r.status ?? 409);
  }
  return json(req, { error: "Unknown action." }, 400);
}

// Look a Checkout Session up with Stripe (Stripe is the source of truth) and, if it's paid in full for the right
// sale and amount, mark the deposit or balance paid. Safe to call twice: only the first call moves the sale.
// deno-lint-ignore no-explicit-any
async function settleStripe(sessionId: string, saleId?: string): Promise<{ ok: boolean; already?: boolean; kind?: string; amount?: number; error?: string; status?: number }> {
  const db = admin();
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return { ok: false, error: "We couldn't read the payment result. Call or text Shaun at 236-304-4424 before trying again.", status: 400 };
  const { data: sess } = await db.from("payment_sessions").select("*").eq("checkout_token", sessionId).maybeSingle();
  if (!sess || (saleId && sess.sale_id !== saleId)) return { ok: false, error: "We couldn't match this payment. Call or text Shaun at 236-304-4424 and we'll sort it out.", status: 404 };
  if (sess.paid_at) return { ok: true, already: true, kind: sess.kind, amount: Number(sess.amount) };
  // deno-lint-ignore no-explicit-any
  let cs: any;
  try { cs = await getSession(sessionId); } catch (e) {
    console.error("pay confirm lookup", sessionId, e);
    return { ok: false, error: "Your payment went to Stripe, but we couldn't confirm it just now. Please don't pay again. Shaun will confirm it and be in touch.", status: 502 };
  }
  const ok = cs.payment_status === "paid" && String(cs.currency).toLowerCase() === "cad" && Number(cs.amount_total) === cents(sess.amount) && cs.metadata?.sale_id === sess.sale_id;
  if (!ok) {
    if (cs.payment_status === "paid") await logEvent(sess.sale_id, "pay_mismatch", null, { session: sessionId, amount: Number(cs.amount_total) / 100, expected: Number(sess.amount) });
    return { ok: false, error: cs.payment_status === "paid" ? "This payment didn't match your agreement. Call or text Shaun at 236-304-4424." : "This payment hasn't gone through yet. If you were charged, call or text Shaun at 236-304-4424 before trying again." };
  }
  const pi = cs.payment_intent, card = pi?.latest_charge?.payment_method_details?.card;
  const { data: claimed } = await db.from("payment_sessions").update({
    transaction_id: String(pi?.id ?? sessionId), paid_at: new Date().toISOString(), card_type: card?.brand ?? null, card_last4: card?.last4 ?? null,
  }).eq("id", sess.id).is("paid_at", null).select("id");
  if (!claimed?.length) return { ok: true, already: true, kind: sess.kind, amount: Number(sess.amount) };
  const { data: sale } = await db.from("sales").select("*, customers(*)").eq("id", sess.sale_id).single();
  const detail = { via: "stripe", txn: String(pi?.id ?? ""), session: sessionId, amount: Number(sess.amount), card: card ? `${card.brand} ${card.last4}` : null };
  if (sess.kind === "deposit") await markDepositPaid(sale, detail);
  else await markBalancePaid(sale, detail);
  return { ok: true, kind: sess.kind, amount: Number(sess.amount) };
}

// POST from Stripe (signed). Paid checkouts are settled here too; a failed card tells the salesperson and admins.
async function route_stripe_webhook(req: Request): Promise<Response> {
  const raw = await req.text();
  const secret = (await admin().from("settings").select("v").eq("k", "stripe_webhook_secret").maybeSingle()).data?.v ?? "";
  if (!(await verifyWebhook(raw, req.headers.get("stripe-signature"), secret))) return new Response("bad signature", { status: 400 });
  // deno-lint-ignore no-explicit-any
  let ev: any = {};
  try { ev = JSON.parse(raw); } catch { return new Response("ok"); }
  const o = ev.data?.object ?? {};
  try {
    if (ev.type === "checkout.session.completed" || ev.type === "checkout.session.async_payment_succeeded") {
      if (o.payment_status === "paid") await settleStripe(String(o.id));
    } else if (ev.type === "payment_intent.payment_failed" && o.metadata?.sale_id) {
      await cardDeclined(String(o.metadata.sale_id), Number(o.amount) / 100, String(o.last_payment_error?.message ?? ""));
    }
  } catch (e) { console.error("stripe webhook", ev.type, e); return new Response("retry", { status: 500 }); }
  return new Response("ok");
}

// A declined card: log it and let the salesperson and admins know, so someone can help. Once per sale per hour.
async function cardDeclined(saleId: string, amount: number, reason: string) {
  const db = admin();
  const { data: sale } = await db.from("sales").select("*, customers(*)").eq("id", saleId).maybeSingle();
  if (!sale) return;
  const { count } = await db.from("sale_events").select("id", { count: "exact", head: true }).eq("sale_id", saleId).eq("kind", "card_declined").gte("created_at", new Date(Date.now() - 3600e3).toISOString());
  await logEvent(sale.id, "card_declined", null, { amount, reason: reason.slice(0, 200) });
  if ((count ?? 0) > 0) return;
  try {
    const c = sale.customers;
    const to = await staffEmails("sales", sale.salesperson_id);
    if (to.length) await sendEmail({ from: NOAH_FROM, reply_to: NOAH_REPLY, to, subject: `Card declined: agreement #${sale.number}, ${c.name}`,
      html: emailShell({ team: true, preheader: `${c.name}'s card was declined for ${money(amount)}.`, body:
        `<p>${escapeHtml(c.name)} tried to pay ${money(amount)} on agreement #${sale.number} and the card was declined${reason ? ` (Stripe says: ${escapeHtml(reason)})` : ""}.</p>
<p>Stripe's payment page lets them try again or use another card. With a purchase this size, their card company may be holding it: a quick call from you to suggest they call the number on the back of their card usually sorts it.</p>${button(`${SITE_URL}/staff/#sale-${sale.id}`, "Open in staff portal")}` }) });
  } catch (e) { console.error("declined email", sale.number, e); }
}

// ---- stripe-setup ----
// POST {}  Admin. Creates the Stripe webhook (or replaces ours) and saves its signing secret server side.
async function route_stripe_setup(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await adminOnly(req);
  if (!me) return jsonAuth(req, { error: "Admins only." }, 403);
  try {
    const w = await setupWebhook(`${FUNCTIONS_URL}/portal/stripe-webhook`);
    await admin().from("settings").upsert({ k: "stripe_webhook_secret", v: w.secret });
    return jsonAuth(req, { ok: true, live: w.livemode });
  } catch (e) { return jsonAuth(req, { error: (e as Error).message }, 502); }
}
// ---- pay-link ----
// POST {sale_id, email_customer}  Staff. The sale's pay page link, and optionally emails it to the customer
// for whatever is owing now (deposit or balance).
async function route_pay_link(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const b = await req.json().catch(() => ({}));
  const r0 = await staffSale(req, String(b.sale_id ?? ""));
  if (r0.err) return r0.err;
  const { me, sale } = r0;
  const due = amountDue(sale);
  if (!due) return jsonAuth(req, { error: sale.status === "awaiting_customer" || sale.status === "draft" ? "The pay link is ready once the customer signs." : "Nothing is owing on this sale right now." }, 409);
  const link = await payLinkFor(sale);
  if (b.email_customer) {
    const c = sale.customers;
    const body = due.kind === "deposit"
      ? payWhy(sale, link)
      : `<p>Your ${escapeHtml(productWhat(sale))} is getting close. Your remaining balance is <b>${money(sale.balance)}</b>. Paying it two weeks before delivery means delivery day is simple, with nothing to sort out at the door.</p>
${sale.delivery_window ? `<p>Your delivery window: <b>${escapeHtml(windowLabel(sale.delivery_window))}</b>.</p>` : ""}
<p>You can pay securely online by card, right from your phone or computer:</p>${button(link, "Pay my balance")}`;
    await sendEmail({
      from: FROM, to: c.email, reply_to: REPLY_TO, subject: due.kind === "deposit" ? `Lock in your Zen: your ${payTerms(sale).noun} for agreement #${sale.number}` : `Your balance, then your Zen is on its way (agreement #${sale.number})`,
      html: emailShell({ preheader: due.kind === "deposit" ? `Pay your ${payTerms(sale).noun} securely online.` : "Pay your balance securely online before delivery.", body:
        `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p>${body}<p style="color:${MUTED}">Questions? Call or text me at 236-304-4424.</p><p>Shaun</p>` }),
    });
    await logEvent(sale.id, due.kind === "deposit" ? "pay_link_emailed" : "balance_link_emailed", me!.user.id, { to: c.email });
  }
  return jsonAuth(req, { ok: true, link, kind: due.kind, amount: due.amount });
}

// Scheduled: checks open deposit invoices and marks paid ones.
async function route_qb_sync(req: Request): Promise<Response> {
  const db = admin();
  const { data: ok } = await db.rpc("check_cron_secret", { s: req.headers.get("x-cron-secret") ?? "" });
  if (ok !== true) return new Response("Forbidden", { status: 403 });
  const st = await qbStatus();
  if (!st.connected) return new Response(JSON.stringify({ skipped: "not connected" }));
  const { data: open } = await db.from("sales").select("*, customers(*)").eq("status", "signed").not("qb_deposit_invoice_id", "is", null).limit(100);
  const paid = [];
  for (const sale of open ?? []) {
    try {
      const { balance, viewed } = await invoiceBalance(sale.qb_deposit_invoice_id);
      if (balance > 0) { if (viewed) await nudgeIfStuck(sale, sale.qb_deposit_invoice_id, sale.qb_invoice_link, Number(sale.deposit), payTerms(sale).noun); continue; }
      if (await markDepositPaid(sale, { invoice: sale.qb_deposit_invoice_id, via: "quickbooks" })) paid.push(sale.number);
    } catch (e) { console.error("sync", sale.number, e); }
  }
  // Balance invoices: mark the balance paid and say thank you.
  const { data: owing } = await db.from("sales").select("*, customers(*)").not("qb_balance_invoice_id", "is", null).is("balance_paid_at", null).neq("status", "cancelled").limit(100);
  const balances = [];
  for (const sale of owing ?? []) {
    try {
      const { balance, viewed } = await invoiceBalance(sale.qb_balance_invoice_id);
      if (balance > 0) { if (viewed) await nudgeIfStuck(sale, sale.qb_balance_invoice_id, sale.qb_balance_link, Number(sale.balance), "balance"); continue; }
      if (await markBalancePaid(sale, { invoice: sale.qb_balance_invoice_id, via: "quickbooks" })) balances.push(sale.number);
    } catch (e) { console.error("balance sync", sale.number, e); }
  }
  return new Response(JSON.stringify({ checked: (open ?? []).length, paid, balances }), { headers: { "Content-Type": "application/json" } });
}


// ---- Delivery team ----
// The delivery team (role 'delivery'), admins and salespeople (their own deals) see upcoming deliveries,
// record the serial number, add photos of the tub in place and mark it delivered.
// deno-lint-ignore no-explicit-any
async function deliveryCaller(req: Request): Promise<any> {
  const me = await caller(req);
  if (!me || !["admin", "staff", "delivery"].includes(me.profile.role) || !hasMenu(me, "deliveries")) return null;
  return me;
}
// deno-lint-ignore no-explicit-any
function canDeliver(me: any, sale: any) { return me.profile.role !== "staff" || sale.salesperson_id === me.user.id; }
const signedUrls = async (paths: string[]) => {
  if (!paths?.length) return [];
  const { data } = await admin().storage.from("agreements").createSignedUrls(paths, 3600);
  return (data ?? []).map((d) => d.signedUrl).filter(Boolean);
};
function readPhotos(raw: unknown, max: number): { bytes: Uint8Array; type: string }[] | string {
  const out: { bytes: Uint8Array; type: string }[] = [];
  for (const d of (Array.isArray(raw) ? raw : []).slice(0, max)) {
    const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(d));
    if (!m) return "Photos must be JPG or PNG images.";
    const bin = atob(m[2]);
    if (bin.length > 4_000_000) return "One of the photos is too large. Try again.";
    out.push({ bytes: Uint8Array.from(bin, (ch) => ch.charCodeAt(0)), type: m[1] });
  }
  return out;
}

// Delivery photos are labelled by their file name (Dec 9, 2026, Shaun: side 1 to 4, or one photo for a drop-off).
const PHOTO_SLOTS: Record<string, string> = { "side-1": "Side 1", "side-2": "Side 2", "side-3": "Side 3", "side-4": "Side 4", "corner-1": "Corner 1", "corner-2": "Corner 2", "corner-3": "Corner 3", "corner-4": "Corner 4", "cover": "Cover", "dropoff": "Where we left it", "serial": "Serial label", "extra": "Extra" };
const photoItems = async (paths: string[]) => {
  if (!paths?.length) return [];
  const { data } = await admin().storage.from("agreements").createSignedUrls(paths, 3600);
  return paths.map((p, i) => ({ path: p, url: data?.[i]?.signedUrl ?? "", slot: slotOf(p) })).filter((x) => x.url);
};
const slotOf = (path: string) => { const m = /delivery-\d+-([a-z0-9-]+?)(?:-\d+)?\.(?:jpg|png)$/.exec(path); return m && PHOTO_SLOTS[m[1]] ? m[1] : ""; };

// POST {}  Upcoming deliveries (paid or booked) and anything delivered in the last two weeks.
async function route_deliveries(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  let q = admin().from("sales").select("id, number, status, salesperson_id, rep_name, est_delivery, other, crew_accepted_at, delivery_team_id, product_type, tub_make, tub_model, shell_colour, siding, spa_cover, steps, lifter, extras, delivery_window, delivery_date, delivered_at, serial_number, delivery_notes, delivery_photo_paths, balance, balance_paid_at, customers(name, address, city_pc, cell, access_notes, access_wiring, access_crane, access_photo_paths, access_photo_notes, access_customer_notes, ready, access_sent_at)")
    .or(`status.in.(signed,deposit_paid,delivery_scheduled),and(status.eq.delivered,delivered_at.gte.${since})`)
    .order("delivery_date", { ascending: true, nullsFirst: false }).limit(200);
  if (me.profile.role === "staff") q = q.eq("salesperson_id", me.user.id);
  const { data, error } = await q;
  if (error) return jsonAuth(req, { error: "Couldn't load deliveries." }, 500);
  const rows = [];
  // A delivery crew sees the tubs assigned to them, plus any not assigned to a crew yet.
  const mine = (data ?? []).filter((s) => me.profile.role !== "delivery" || !s.delivery_team_id || s.delivery_team_id === me.user.id);
  const names = await salespeopleNames(mine.map((s) => s.salesperson_id));
  const addons = await addonNames();
  for (const s of mine) {
    const row: Record<string, unknown> = { ...s, photos: await photoItems(s.delivery_photo_paths ?? []), job: jobFor(s, names, addons), access: await accessOf(s.customers ?? {}), crew: s.delivery_team_id ? await teamName(s.delivery_team_id) : "" };
    // The crew sees the customer's name, phone and address (Shaun, Dec 15, 2026, replacing "once the day is booked"),
    // but never money: no balance or prices.
    if (me.profile.role === "delivery") { delete row.balance; delete row.balance_paid_at; row.extras = (s.extras ?? []).map((x: { name?: string }) => ({ name: x.name })); }
    rows.push(row);
  }
  // Deliveries being planned before the customer buys (Dec 15, 2026).
  const plans = [];
  let pq = admin().from("customers").select(PLAN_FIELDS).not("delivery_team_id", "is", null).order("plan_assigned_at", { ascending: false }).limit(100);
  if (me.profile.role === "delivery") pq = pq.eq("delivery_team_id", me.user.id);
  else if (me.profile.role === "staff") pq = pq.eq("created_by", me.user.id);
  for (const c of (await pq).data ?? []) {
    if (await sold(admin(), c.id)) continue;
    plans.push(await planFor(c, me.profile.role));
  }
  return jsonAuth(req, { deliveries: rows, plans, role: me.profile.role });
}

// POST {sale_id, serial_number?, notes?, photos?: [dataUrl], delivered?: boolean}
async function route_delivery_record(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: sale } = await db.from("sales").select("*, customers(*)").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!sale) return jsonAuth(req, { error: "Sale not found." }, 404);
  if (!canDeliver(me, sale)) return jsonAuth(req, { error: "This isn't your sale." }, 403);
  if (me.profile.role === "delivery" && sale.delivery_team_id && sale.delivery_team_id !== me.user.id) return jsonAuth(req, { error: "This delivery is assigned to another crew." }, 403);
  if (["draft", "awaiting_customer", "cancelled"].includes(sale.status)) return jsonAuth(req, { error: "This sale hasn't been signed yet." }, 409);
  const photos = readPhotos(b.photos, 8);
  if (typeof photos === "string") return jsonAuth(req, { error: photos }, 400);
  let paths: string[] = [...(sale.delivery_photo_paths ?? [])];
  // A labelled photo (side-1..side-4, dropoff, serial) replaces the one already in that slot; "extra" adds.
  const slot = PHOTO_SLOTS[String(b.slot ?? "")] ? String(b.slot) : "";
  if (slot && slot !== "extra" && photos.length) {
    const old = paths.filter((p) => slotOf(p) === slot);
    if (old.length) { await db.storage.from("agreements").remove(old); paths = paths.filter((p) => slotOf(p) !== slot); }
  }
  if (Array.isArray(b.remove)) {
    const rm = paths.filter((p) => (b.remove as unknown[]).map(String).includes(p) || (b.remove as unknown[]).map(String).includes(slotOf(p)));
    if (rm.length) { await db.storage.from("agreements").remove(rm); paths = paths.filter((p) => !rm.includes(p)); }
  }
  if (paths.length + photos.length > 16) return jsonAuth(req, { error: "That's plenty of photos for one delivery (16 at most)." }, 400);
  const stamp = Date.now();
  for (let i = 0; i < photos.length; i++) {
    const path = `${sale.id}/delivery-${stamp}-${slot ? slot + "-" : ""}${i + 1}.${photos[i].type === "image/png" ? "png" : "jpg"}`;
    const up = await db.storage.from("agreements").upload(path, photos[i].bytes, { contentType: photos[i].type, upsert: true });
    if (up.error) return jsonAuth(req, { error: "A photo didn't upload. Please try again." }, 500);
    paths.push(path);
  }
  const patch: Record<string, unknown> = { delivery_photo_paths: paths };
  if (b.serial_number !== undefined) patch.serial_number = String(b.serial_number ?? "").trim().slice(0, 80) || null;
  if (b.notes !== undefined) patch.delivery_notes = String(b.notes ?? "").trim().slice(0, 2000) || null;
  const delivering = b.delivered === true && sale.status !== "delivered";
  if (delivering) {
    const finalSerial = "serial_number" in patch ? patch.serial_number : sale.serial_number;
    if (!String(finalSerial ?? "").trim()) return jsonAuth(req, { error: "Add the serial number before marking it delivered. It's on the label inside the equipment bay." }, 400);
    Object.assign(patch, { status: "delivered", delivered_at: new Date().toISOString(), delivered_by: me.user.id });
  }
  const { error } = await db.from("sales").update(patch).eq("id", sale.id);
  if (error) return jsonAuth(req, { error: "Couldn't save the delivery." }, 500);
  if (delivering) {
    // The thank-you and rating request goes out ten minutes later (route review-requests); the rating belongs to the crew.
    const team = sale.delivery_team_id ?? (me.profile.role === "delivery" ? me.user.id : null);
    await db.from("delivery_reviews").upsert({ sale_id: sale.id, team_id: team, send_after: new Date(Date.now() + 10 * 60e3).toISOString() }, { onConflict: "sale_id", ignoreDuplicates: true });
    // The salesperson and admins hear it's in (Dec 10, 2026, Shaun).
    try {
      const to = await teamTo(sale.salesperson_id);
      const crew = team ? await teamName(team) : "The delivery team";
      const serial = String(("serial_number" in patch ? patch.serial_number : sale.serial_number) ?? "");
      if (to.length) await sendEmail({
        from: NOAH_FROM, to, reply_to: NOAH_REPLY, subject: `Delivered: ${productWhat(sale)} for ${firstNameOf(sale.customers?.name ?? "") || "the customer"} (#${sale.number})`,
        html: emailShell({ team: true, preheader: `${crew} marked it delivered.`, body:
          `<p><b>${escapeHtml(crew)}</b> marked agreement #${sale.number} delivered: ${escapeHtml(productWhat(sale))} for ${escapeHtml(sale.customers?.name ?? "the customer")}${sale.customers?.city_pc ? ` in ${escapeHtml(sale.customers.city_pc)}` : ""}.</p>
<p>Serial number: <b>${escapeHtml(serial || "not recorded")}</b><br>Photos: <b>${paths.length}</b></p>
<p>The customer has their Welcome to Zen Time email, and the rating request goes out in ten minutes.${Number(sale.balance) > 0 && !sale.balance_paid_at ? ` <b>Note: the balance of ${money(sale.balance)} is still showing as owing.</b>` : ""}</p>
${button(`${SITE_URL}/staff/#sale-${sale.id}`, "Open the sale")}` }),
      });
    } catch (e) { console.error("delivered staff email", e); }
  }
  await logEvent(sale.id, delivering ? "delivered" : "delivery_updated", me.user.id, { serial: patch.serial_number ?? sale.serial_number ?? null, photos: photos.length });
  // Welcome to Zen Time: tell the customer their warranty details are safely on file, and where to find help.
  if (delivering && sale.customers?.email) {
    const c = sale.customers;
    try {
      const link = await loginLink(c.email, "/portal/");
      await sendEmail({
        from: FROM, to: c.email, reply_to: REPLY_TO, subject: "Your Zen is home. Welcome to Zen Time.",
        html: emailShell({ preheader: "Your hot tub is in place. Here are your next steps.", body:
          `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p><p>Your ${escapeHtml(productWhat(sale))} is in place. Thank you for trusting us with it.</p>
${h("Your next steps")}
<p>Once the electrician has connected it, fill it from your garden hose and start it up. Page 4 of your <a href="${SITE_URL}/assets/docs/aquazen-owners-manual.pdf">owner's manual</a> walks you through it. The water takes about 8 to 12 hours to heat, and then your Zen Time begins.</p>
${h("Your warranty details are on file")}
<p>Our delivery team recorded your serial number${("serial_number" in patch ? patch.serial_number : sale.serial_number) ? ` (<b>${escapeHtml(String("serial_number" in patch ? patch.serial_number : sale.serial_number))}</b>)` : ""} and took photos of your ${productNoun(sale)} in place. They're saved in your portal, so if you ever need warranty work you won't have to go looking for anything.</p>
${h("Everything in one place")}
<p>Your portal has water care guides, answers to the questions new owners ask most, and a button to request service. Your <a href="${SITE_URL}/assets/docs/aquazen-owners-manual.pdf">owner's manual</a> has the full routine and your control panel. A few minutes of care each week keeps your water clear and soft, so your time in the tub is just for relaxing.</p>
${button(link, "Open my portal")}
<p style="color:${MUTED}">Anything at all, call or text me at 236-304-4424.</p><p>Shaun</p>` }),
      });
      await logEvent(sale.id, "delivered_emailed", me.user.id, { to: c.email });
    } catch (e) { console.error("delivered email", e); }
  }
  return jsonAuth(req, { ok: true, photos: await photoItems(paths), status: delivering ? "delivered" : sale.status });
}

// ---- Customer portal: delivery photos and service requests ----
// deno-lint-ignore no-explicit-any
async function customerSales(me: any): Promise<{ ids: string[]; customers: any[] }> {
  const { data } = await admin().from("customers").select("*").eq("user_id", me.user.id);
  return { ids: (data ?? []).map((c) => c.id), customers: data ?? [] };
}

// POST {sale_id}  The customer (or staff) gets their delivery photos and service history.
async function route_portal_details(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: sale } = await db.from("sales").select("id, customer_id, salesperson_id, delivery_photo_paths").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!sale) return jsonAuth(req, { error: "Not found." }, 404);
  const mine = (await customerSales(me)).ids.includes(sale.customer_id);
  if (!mine && me.profile.role !== "admin" && !(me.profile.role === "staff" && sale.salesperson_id === me.user.id)) return jsonAuth(req, { error: "Not found." }, 404);
  const { data: reqs } = await db.from("service_requests").select("number, topic, message, status, booked_for, created_at").eq("customer_id", sale.customer_id).order("created_at", { ascending: false }).limit(20);
  return jsonAuth(req, { photos: await signedUrls(sale.delivery_photo_paths ?? []), requests: reqs ?? [] });
}

const TOPICS: Record<string, string> = { water: "Water care", heating: "Heating or temperature", jets: "Jets or pumps", leak: "A leak", controls: "Controls or error code", cover: "Cover or lifter", other: "Something else" };

// POST {sale_id, topic, message, photos?: [dataUrl]}  A customer asks for service. Shaun is emailed right away.
async function route_service_request(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in to your portal first." }, 401);
  const b = await req.json().catch(() => ({}));
  const message = String(b.message ?? "").trim().slice(0, 3000);
  if (message.length < 5) return jsonAuth(req, { error: "Tell us a little about what's going on." }, 400);
  const topic = TOPICS[String(b.topic)] ? String(b.topic) : "other";
  const db = admin();
  const { data: sale } = await db.from("sales").select("*, customers(*)").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!sale || !(await customerSales(me)).ids.includes(sale.customer_id)) return jsonAuth(req, { error: "We couldn't find that hot tub on your account." }, 404);
  const photos = readPhotos(b.photos, 4);
  if (typeof photos === "string") return jsonAuth(req, { error: photos }, 400);
  const { data: row, error } = await db.from("service_requests").insert({ customer_id: sale.customer_id, sale_id: sale.id, created_by: me.user.id, topic, message }).select("id, number").single();
  if (error || !row) return jsonAuth(req, { error: "Couldn't send your request. Please call or text 236-304-4424." }, 500);
  const paths: string[] = [];
  for (let i = 0; i < photos.length; i++) {
    const path = `${sale.id}/service-${row.number}-${i + 1}.${photos[i].type === "image/png" ? "png" : "jpg"}`;
    const up = await db.storage.from("agreements").upload(path, photos[i].bytes, { contentType: photos[i].type, upsert: true });
    if (!up.error) paths.push(path);
  }
  if (paths.length) await db.from("service_requests").update({ photo_paths: paths }).eq("id", row.id);
  const c = sale.customers;
  const to = await orShaun(staffEmails("service"));
  try {
    await sendEmail({
      from: NOAH_FROM, to, reply_to: c.email || REPLY_TO, subject: `Service request #${row.number}: ${c.name} (${TOPICS[topic]})`,
      html: emailShell({ team: true, preheader: `${c.name} asked for service on their ${productWhat(sale)}.`, body:
        `<p><b>${escapeHtml(c.name)}</b> asked for service on their ${escapeHtml(productWhat(sale))}${sale.serial_number ? ` (serial ${escapeHtml(sale.serial_number)})` : ""}.</p>
<p><b>${escapeHtml(TOPICS[topic])}</b></p><p style="white-space:pre-wrap">${escapeHtml(message)}</p>
<p>${escapeHtml(c.cell ?? "")} &nbsp; ${escapeHtml(c.email ?? "")}<br>${escapeHtml([c.address, c.city_pc].filter(Boolean).join(", "))}</p>
${paths.length ? `<p>${paths.length} photo${paths.length > 1 ? "s" : ""} attached in the staff portal.</p>` : ""}
${button(`${SITE_URL}/staff/#service`, "Open in the staff portal")}` }),
    });
    await sendEmail({
      from: FROM, to: c.email, reply_to: REPLY_TO, subject: `We're on it: your service request (#${row.number})`,
      html: emailShell({ preheader: "Thanks for letting us know. Here's what happens next.", body:
        `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p><p>Thanks for letting us know. Your request is in, and I'll be in touch within one business day to sort it out.</p>
<p>The sooner we hear about something, the smaller it usually is, so you did exactly the right thing. Your serial number and delivery photos are already on file, so there's nothing else you need to find.</p>
<p style="color:${MUTED}">If it's urgent, like a leak or no heat in cold weather, call or text me at 236-304-4424.</p><p>Shaun</p>` }),
    });
  } catch (e) { console.error("service email", e); }
  return jsonAuth(req, { ok: true, number: row.number });
}

// POST {id?}  Staff: list service requests (admins all, salespeople their customers). With id: that request's photos.
async function route_service_list(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!hasMenu(me, "service")) return jsonAuth(req, { error: "You don't have the Service menu." }, 403);
  const db = admin();
  const { data, error } = await db.from("service_requests").select("*, customers(name, cell, email, address, city_pc, created_by), sales(number, product_type, tub_model, serial_number, delivered_at)").order("created_at", { ascending: false }).limit(300);
  if (error) return jsonAuth(req, { error: "Couldn't load service requests." }, 500);
  // deno-lint-ignore no-explicit-any
  const rows = (data ?? []).filter((r: any) => me!.profile.role !== "staff" || r.customers?.created_by === me!.user.id);
  const out = [];
  for (const r of rows) out.push({ ...r, photos: await signedUrls(r.photo_paths ?? []) });
  return jsonAuth(req, { requests: out });
}

// POST {id, status?, staff_notes?, booked_for?}
async function route_service_update(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || !hasMenu(me, "service")) return jsonAuth(req, { error: "You don't have the Service menu." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: r } = await db.from("service_requests").select("*, customers(created_by)").eq("id", String(b.id ?? "")).maybeSingle();
  if (!r || (me.profile.role === "staff" && r.customers?.created_by !== me.user.id)) return jsonAuth(req, { error: "Not found." }, 404);
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (["new", "booked", "done"].includes(b.status)) patch.status = b.status;
  if (b.staff_notes !== undefined) patch.staff_notes = String(b.staff_notes ?? "").slice(0, 3000) || null;
  if (b.booked_for !== undefined) patch.booked_for = /^\d{4}-\d{2}-\d{2}$/.test(String(b.booked_for)) ? String(b.booked_for) : null;
  const { error } = await db.from("service_requests").update(patch).eq("id", r.id);
  if (error) return jsonAuth(req, { error: "Couldn't save." }, 500);
  return jsonAuth(req, { ok: true });
}

// ---- Ad studio (admins): AI writes four hooks in Shaun's voice. Needs the ANTHROPIC_API_KEY secret. ----
const ADS_BRAND = `You write Facebook and Instagram ad copy for AquaZen, the hot tub store in Burnaby, BC owned by Shaun and Tovi (never give a street address).
- Sells AquaSolus hot tubs, swim spas and mini pools (always spell it AquaSolus). Showroom tubs are on their way from AquaSolus, so for now Shaun does in-home consultations by appointment (he comes to them). Own crew delivers from Whistler to Hope. Phone and text 236-304-4424. Website aquazen.ca.
- The why: a place of peace at home. Hot tub time is "Zen Time". Main call to action is "Find your Zen" (a short quiz on aquazen.ca that shows the two best hot tubs for you). Tagline: "Your Zen is calling."
- Every hot tub should deliver four things: luxury, healthy low-maintenance water, eco-friendly and energy efficient, and a massage that releases tension.
- Facts you may use: 56-frame pumps, not 48-frame. AQ10 insulation keeps 100% of the water insulated 100% of the time (full foam leaves the pumps, heater and lines bare). Double ozonator, so care is one teaspoon of chlorine after each soak. Shaun has over twenty years in the industry. Some stores cut corners and skip the best options, then make it up on chemicals and service calls; AquaZen sells the best options from day one.
- Voice: warm, plain, confident, like Shaun talking to a neighbour. Canadian spelling. Never use em dashes or en dashes. No hype words, no emojis, no hashtags.
- The people: Shaun McAvoy, founder, and Tovi, co-owner (Shaun calls her the Zen in AquaZen). Say only what the brief says about them; never invent their history, credentials or quotes beyond it.
- Never invent prices, discounts, statistics, reviews, awards or customer stories. Only mention an offer if the user gives one, worded exactly as given. Never mention other stores by name. Never write "Stop going. Start being."
- The why above is background so you understand us. It is not a script. Don't fall back on our slogans: every ad should sound like it was written fresh for this brief.`;

// Lines we've used so often they've gone stale. The AI must not reuse them or close variations.
const ADS_WORN = ["Your Zen is calling", "Choose a better evening", "Disconnect on purpose", "The massage you keep putting off", "The massage you've been missing", "A place of peace, right in your own backyard", "Nowhere else to be", "Twenty minutes of Zen Time", "Put the phone down", "Your phone can have the night off", "Built for BC winters", "Healthy water, made simple", "56-frame pumps. Not 48"];

// The SCP ad language. Drawn only from SCP Core (Act One, Core Skill 1: The Pattern Interrupt; Act Two: The Presentation)
// and Foundations of Professional Selling. Shaun picks factors and techniques in the Ad Brief; these are what the AI is told.
const ADS_SCP = `Write in the SCP ad language. Always:
- Inside out: emotion makes the decision, logic justifies it. Open with meaning, never a spec.
- The coffee shop test: plain human words you'd say to a friend, people not "the company", feeling words, Shaun's own opinion where it fits. No corporate words (premium, solutions, leverage, industry-leading, state-of-the-art).
- Clarity and certainty: short, clear, powerful. Statements, not hopeful questions. No hedge words (kind of, maybe, basically, I think).
- The emotional journey: meet the reader where they are. Never pressure, never hype, no exclamation marks.
- Positive emotional tension: an honest gap between wanting it and having it, so the call to action is the natural next step.
- Ethics (Foundations, the five rules of A-C-A and ethical persuasion): tell the truth. Never invent customers, stories, numbers, deadlines, stock levels or offers.`;

const ADS_FACTORS: Record<string, { n: string; d: string; fact?: string }> = {
  emotional: { n: "Emotional connection", d: "Help the reader vividly picture their life improved. When they can see it, they can feel it, and when they feel it, acting becomes natural." },
  loss: { n: "Fear of loss", fact: "the real limit", d: "Losses loom larger than gains. Show what waiting costs (the inaction cost) using only the real limit given. Use the transparency tone: 'I'd hate for you to miss it', never a fake buyer or fake scarcity." },
  urgency: { n: "Sense of urgency", fact: "the real timing", d: "Give a real reason to act now: time (the real deadline given), life (their own goal, like being in the water before the cold sets in) or momentum. Urgency is calm and helpful; pressure is selfish." },
  jones: { n: "Jones effect", fact: "the real pattern or customer", d: "Social proof. Nobody wants to be first; everyone wants to be next. Use only the real pattern or customer given, as the broad herd, a specific tribe or a local neighbour. 'My customers love this' beats 'I think'." },
  greed: { n: "Greed (value)", fact: "the real value", d: "People want to feel like savvy buyers. Widen the gap between what it should cost and what it does: set the anchor first, then the offer, or give a free bonus instead of a discount. Use only the real numbers given." },
  indifference: { n: "Indifference", d: "Calm, unattached confidence: 'If it's a fit, wonderful. If not, no hard feelings.' Be the prize, not the pest. People lean in when you lean back. Never needy." },
  reciprocity: { n: "Reciprocity", d: "Give a genuinely useful insight or tip for free, so value arrives before any ask." },
  authority: { n: "Authority", d: "Lead like the expert who has done this a thousand times: statements, a clear recommendation, a clear next step. Shaun has over twenty years in the industry." },
  consistency: { n: "Consistency", d: "Connect to something the reader already believes or wants, so acting is simply staying true to it." },
  suggestion: { n: "Power of suggestion", d: "Remove the burden of choice. Instead of listing options, suggest one clear path, the way a trusted expert would." },
};

const ADS_TECHNIQUES: Record<string, { n: string; d: string }> = {
  interrupt: { n: "Pattern interrupt", d: "People scroll on autopilot, armed with 'just looking'. Break the script with an opener that is unexpected, sincere and good to receive: gratitude, a genuine observation, honest humour, a question nobody else asks, or plain honesty about how AquaZen works. Never a gimmick or clickbait; a trick puts the guard back up higher. Say one true thing, then let it land. Set a warm temperature from the first line." },
  why: { n: "Inside-out WHY", d: "Connect AquaZen's purpose (a place of peace at home, a better evening, disconnecting on purpose) to the reader's reason for buying, before any product." },
  empathy: { n: "Empathy bridge", d: "Reflect the reader's real reason (what they want changed in their life, like their evenings back) and connect it, genuinely, to why AquaZen does this work." },
  story: { n: "Company story", d: "A founding problem beats a marketing fact. The industry scar AquaZen exists to heal: stores often cut corners and skip the best options, then make it up on chemicals and service calls. The belief, the commitment (the right equipment from day one), the result for the reader. Human and short." },
  howproof: { n: "HOW as proof", d: "Prove the WHY with a real decision: anchor (the belief), decision (what was done about it), distinction (why it's the harder, better way)." },
  shortcut: { n: "Standard versus shortcut", d: "Show the easy way often taken, then the way AquaZen and AquaSolus chose, and what it costs them to do it right. Never name or criticise anyone." },
  what: { n: "WHAT as proof", d: "One feature turned into proof, tied to the reader's life ('so you...'). The anchor proves the WHY; a shield answers an unspoken worry (upkeep, running cost, winter, what if something goes wrong)." },
  ownership: { n: "Ownership picture", d: "Help the reader picture it already theirs: a Friday night, a cold evening, the first soak after a long day." },
  reframe: { n: "Challenger reframe", d: "Hook with something counterintuitive, reframe a common belief (price tag versus cost of owning it, number of jets versus where they hit, summer versus winter), then connect it to the reader's life. Teach, never argue. Warmth first, then competence." },
  thirdvoice: { n: "Third voice", d: "Carry a truth through someone else's story so the reader doesn't have to defend against it. Use only a real story given, or the general pattern ('what tends to happen is...'). Never invent a customer." },
  identity: { n: "Identity", d: "People buy a better version of themselves. Reflect who the reader is becoming (someone who takes their evenings back, someone serious about recovery)." },
  connect: { n: "A-C-A Connect", d: "Name what the reader's interest says about them, truthfully: thoughtful, serious about their health, someone who does their homework. People live up to the labels they're given." },
};

const ADS_STAGES: Record<string, string> = {
  uncertainty: "Uncertainty: not shopping yet, maybe just curious. They need safety, warmth and permission to explore, with no pressure.",
  curiosity: "Curiosity: interested and asking questions. They need stimulation, new perspectives and genuine insight.",
  excitement: "Excitement: imagining it. They need validation and a vivid picture, without overhyping.",
  anxiety: "Close to deciding and second-guessing. They need calm reassurance, answers to their worries and permission to proceed.",
};

const ADS_PURPOSES: Record<string, string> = {
  visit: "Get people to book an in-home consultation (Shaun comes to them, by appointment; the showroom tubs are still on their way).",
  quiz: "Get people to take the Find your Zen quiz at aquazen.ca, which shows the two best hot tubs for them.",
  offer: "Promote the offer given, worded exactly as given.",
  trust: "Build trust in AquaZen, so people think of us first when they're ready.",
  other: "The purpose described in the idea.",
};

// deno-lint-ignore no-explicit-any
function adsBrief(b: any) {
  const clean = (s: unknown, n: number) => String(s ?? "").replace(/\s*[—–]\s*/g, ", ").trim().slice(0, n);
  const purpose = ADS_PURPOSES[b.purpose] ? b.purpose : "other";
  const factors = (Array.isArray(b.factors) ? b.factors : []).filter((k: string) => ADS_FACTORS[k]).slice(0, 4);
  const techniques = (Array.isArray(b.techniques) ? b.techniques : []).filter((k: string) => ADS_TECHNIQUES[k]).slice(0, 2);
  const facts: Record<string, string> = {};
  for (const k of factors) if (ADS_FACTORS[k].fact) facts[k] = clean(b.facts?.[k], 300);
  const missing = factors.filter((k: string) => ADS_FACTORS[k].fact && !facts[k]);
  const story = clean(b.story, 500);
  return {
    purpose, factors, techniques, facts, missing, story,
    mode: b.mode === "test" ? "test" : "same",
    idea: clean(b.idea, 600), offer: clean(b.offer, 300), audience: clean(b.audience, 200),
    stage: ADS_STAGES[b.stage] ? b.stage : "curiosity",
    imagery: ["photos", "ai", "mix"].includes(b.imagery) ? b.imagery : "photos",
    photos: Array.isArray(b.photos) ? b.photos.slice(0, 80).map((x: unknown) => clean(x, 40)) : [],
    chosen: clean(b.chosen, 60),
    layouts: Array.isArray(b.layouts) ? b.layouts.slice(0, 12).map((x: unknown) => clean(x, 140)) : [],
    accents: Array.isArray(b.accents) ? b.accents.slice(0, 12).map((x: unknown) => clean(x, 40)) : [],
    styles: Array.isArray(b.styles) ? b.styles.slice(0, 8).map((x: unknown) => clean(x, 80)) : [],
    avoid: Array.isArray(b.avoid) ? b.avoid.slice(0, 40).map((x: unknown) => clean(x, 80)).filter(Boolean) : [],
    look: b.look === "creative" ? "creative" : "on brand", style: clean(b.style, 20) || "modern",
  };
}

function adsBriefText(x: ReturnType<typeof adsBrief>): string {
  const lines = [
    x.idea ? `SHAUN'S IDEA. THIS IS THE AD. Build all four ads around it, take it literally and go where it leads, even if it's nothing like our usual ads. Everything below only supports it:\n${x.idea}` : "",
    x.idea ? `CALL TO ACTION (only the next step, not the subject): ${ADS_PURPOSES[x.purpose]}` : `PURPOSE: ${ADS_PURPOSES[x.purpose]}`,
    x.offer ? `OFFER (use exactly as written): ${x.offer}` : "NO OFFER. Don't mention one.",
    x.audience ? `WHO IT'S FOR: ${x.audience}` : "WHO IT'S FOR: homeowners in the Lower Mainland and Sea to Sky.",
    `WHERE THEY ARE ON THE EMOTIONAL JOURNEY: ${ADS_STAGES[x.stage]}`,
    x.factors.length
      ? `IMPULSE FACTORS (Foundations, Core Skill 5):\n${x.factors.map((k) => `- ${ADS_FACTORS[k].n}: ${ADS_FACTORS[k].d}${x.facts[k] ? ` THE REAL FACT TO USE: ${x.facts[k]}` : ""}`).join("\n")}`
      : "IMPULSE FACTORS: choose what fits, using only factors that need no outside facts (emotional connection, indifference, reciprocity, authority, consistency, power of suggestion).",
    x.techniques.length
      ? `SCP TECHNIQUES:\n${x.techniques.map((k) => `- ${ADS_TECHNIQUES[k].n}: ${ADS_TECHNIQUES[k].d}`).join("\n")}`
      : `SCP TECHNIQUES: choose what fits from: ${Object.values(ADS_TECHNIQUES).map((t) => t.n).join(", ")}.`,
    x.story ? `A REAL CUSTOMER STORY SHAUN GAVE (may be used): ${x.story}` : "",
    x.mode === "test"
      ? "THE FOUR ADS: a test. Keep the purpose and technique the same, and give each ad a different impulse factor so Facebook shows which one wins. Use the factors chosen; if fewer than four were chosen, fill the rest with factors that need no outside facts."
      : "THE FOUR ADS: the same recipe four ways. Every ad uses the chosen factors and techniques, each with a different execution (a different opener, angle and line).",
    `FRESH WORDS: never reuse these worn lines or close variations of them: ${ADS_WORN.join(" / ")}.${x.avoid.length ? ` Recent headlines, don't repeat them or their idea: ${x.avoid.join(" / ")}.` : ""} Each of the four ads needs its own idea and its own words; no two may share an opener, a key phrase or a sentence shape.`,
    `DESIGN: you are the art director as well as the writer. Starting look is ${x.look}, type style ${x.style}, but choose per ad whatever serves its idea. Make the four ads look clearly different from each other: four different layouts unless one layout is obviously right, and vary colour, text position and type.`,
    x.layouts.length ? `LAYOUTS (a key per ad): ${x.layouts.join("; ")}` : "",
    x.accents.length ? `COLOUR (accent per ad, or "" for the layout's standard): ${x.accents.join("; ")}` : "",
    x.styles.length ? `TYPE (style per ad): ${x.styles.join("; ")}` : "",
    "TEXT POSITION (pos per ad): top, middle or bottom. Keep words off faces and the subject.",
    x.chosen ? `IMAGES: Shaun has chosen the photo for every ad: "${x.chosen}"${x.chosen === "Your photo" ? " (his own upload)" : ""}. If it's attached, look at it closely: who or what is in it, the mood, the light. Write each ad to fit that picture and pick layouts that suit it (a portrait of a person suits quote, frame or corner). Set photo to 0 and imagePrompt to "".`
      : x.imagery === "photos" ? `IMAGES: use our photos only. Pick by number, a different photo for each ad, the one that best fits that ad's message (don't default to the first few): ${x.photos.map((p, i) => `${i} ${p}`).join("; ")}`
      : x.imagery === "ai" ? "IMAGES: an AI-generated image for every ad. Write an image prompt for each."
      : `IMAGES: per ad, pick one of our photos by number (${x.photos.map((p, i) => `${i} ${p}`).join("; ")}) or write an AI image prompt, whichever fits the ad better.`,
    "AI IMAGE PROMPTS show settings, moments and feelings (steam rising on a snowy night, a robe on a hook, water close up, a quiet BC backyard at dusk, stars over cedar trees). Never a full hot tub product shot, because an invented tub would misrepresent what we sell; our own photos show the product. No people's faces, no text.",
  ];
  return lines.filter(Boolean).join("\n\n");
}

// deno-lint-ignore no-explicit-any
async function adsClaude(key: string, content: any[], maxTokens = 4000): Promise<any> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: Deno.env.get("ADS_MODEL") || "claude-sonnet-5-5", max_tokens: maxTokens, system: ADS_BRAND + "\n\n" + ADS_SCP, messages: [{ role: "user", content }] }),
  });
  if (!res.ok) { console.error("ads claude", res.status, await res.text().catch(() => "")); throw new Error("answer"); }
  const out = await res.json();
  // deno-lint-ignore no-explicit-any
  const text = (out.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
  try { return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); }
  catch { console.error("ads parse", out.stop_reason, text.slice(0, 1200)); throw new Error("parse"); }
}

// POST {action: "plan" | "write", brief, plan?, note?, image?}  Admins. Plans, then writes, four ads from Shaun's brief.
async function route_ads_write(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "ads");
  if (!me) return jsonAuth(req, { error: "You don't have the Ads menu." }, 403);
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return jsonAuth(req, { error: "AI writing isn't switched on yet. Add an ANTHROPIC_API_KEY secret in Supabase." }, 400);
  const b = await req.json().catch(() => ({}));
  const x = adsBrief(b.brief ?? {});
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image ?? ""));
  const copying = !!(m && m[2].length < 4_000_000);
  if (!x.idea && !copying && x.purpose === "other") return jsonAuth(req, { error: "Pick a purpose, add the idea, or add an ad you like." }, 400);
  if (x.missing.length) return jsonAuth(req, { error: `${x.missing.map((k: string) => ADS_FACTORS[k].n).join(" and ")} needs a real fact to be honest. Add it, or pick a different factor.` }, 400);
  const clean = (s: unknown, n: number) => String(s ?? "").replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim().slice(0, n);
  const factorKeys = Object.keys(ADS_FACTORS), techKeys = Object.keys(ADS_TECHNIQUES);

  // deno-lint-ignore no-explicit-any
  const content: any[] = [];
  if (copying) {
    content.push({ type: "image", source: { type: "base64", media_type: m![1], data: m![2] } });
    content.push({ type: "text", text: "This is someone else's ad that Shaun likes. Use its structure, rhythm, length and feel, and pick the layout and photo of ours closest to its look. Write entirely fresh words about AquaZen. Never reuse its wording, slogans, brand names, claims, numbers or offers." });
  }
  const pm = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.photo ?? ""));
  if (x.chosen && pm && pm[2].length < 3_000_000) {
    content.push({ type: "image", source: { type: "base64", media_type: pm[1], data: pm[2] } });
    content.push({ type: "text", text: "This is the photo Shaun chose for every ad." });
  }
  content.push({ type: "text", text: adsBriefText(x) });

  try {
    if (b.action === "plan") {
      content.push({ type: "text", text: `Plan the four ads before writing them. Reply with only JSON:
{"angle":"one sentence: the core idea all four ads build on","reader":"one sentence: who they are and what they feel right now","ads":[{"factor":"one key from ${factorKeys.join(", ")}","technique":"one key from ${techKeys.join(", ")}","idea":"one sentence: how this ad works and how it looks, in plain words","layout":"a layout key","accent":"","pos":"bottom","style":"","photo":0,"imagePrompt":""}]}
For each ad set either photo (our photo number) or imagePrompt (an AI image prompt), not both.` });
      const j = await adsClaude(key, content, 2500);
      // deno-lint-ignore no-explicit-any
      const ads = (j.ads ?? []).slice(0, 4).map((a: any) => {
        const prompt = x.imagery !== "photos" ? clean(a.imagePrompt, 600) : "";
        return {
          factor: factorKeys.includes(a.factor) ? a.factor : x.factors[0] || "emotional",
          technique: techKeys.includes(a.technique) ? a.technique : x.techniques[0] || "why",
          idea: clean(a.idea, 300), layout: clean(a.layout, 20).split(/[:( ]/)[0],
          accent: clean(a.accent, 12).split(/[ (]/)[0] || undefined, pos: ["top", "middle", "bottom"].includes(a.pos) ? a.pos : undefined, style: clean(a.style, 14).split(/[ (]/)[0] || undefined,
          photo: prompt ? undefined : Math.max(0, Math.min(Math.max(x.photos.length - 1, 0), Number(a.photo) || 0)),
          imagePrompt: prompt || undefined,
        };
      });
      return jsonAuth(req, { plan: { angle: clean(j.angle, 300), reader: clean(j.reader, 300), ads } });
    }

    // Write: follow the approved plan, with Shaun's changes.
    const plan = b.plan && Array.isArray(b.plan.ads) ? b.plan : null;
    if (plan) content.push({ type: "text", text: `THE APPROVED PLAN (follow it):\n${JSON.stringify({ angle: plan.angle, reader: plan.reader, ads: plan.ads }).slice(0, 4000)}` });
    const note = clean(b.note, 600);
    if (note) content.push({ type: "text", text: `SHAUN'S CHANGES TO THE PLAN (these win): ${note}` });
    content.push({ type: "text", text: `Write the four ads. For each give:
- h: headline, at most 7 words
- s: supporting line, at most 14 words
- cta: button text, at most 3 words
- post: the post text above the ad, 2 or 3 short sentences ending with what to do next
- factor and technique: the keys it uses
- layout, accent, pos and style: the design, as planned
- either photo (number) or imagePrompt, as planned
Before you answer, check: no worn line, no recent headline, and no two ads sharing an opener or a phrase. If Shaun gave an idea, every ad is plainly about it.
Reply with only JSON: {"hooks":[{"h":"","s":"","cta":"","post":"","factor":"","technique":"","layout":"","accent":"","pos":"","style":"","photo":0,"imagePrompt":""}]}` });
    const j = await adsClaude(key, content, 4000);
    // deno-lint-ignore no-explicit-any
    const hooks = (j.hooks ?? []).slice(0, 4).map((h: any) => {
      const f = factorKeys.includes(h.factor) ? h.factor : undefined, t = techKeys.includes(h.technique) ? h.technique : undefined;
      const prompt = x.imagery !== "photos" ? clean(h.imagePrompt, 600) : "";
      return {
        h: clean(h.h, 70), s: clean(h.s, 110), cta: clean(h.cta, 22) || "Find your Zen", post: clean(h.post, 600),
        factor: f, technique: t,
        principle: [f && ADS_FACTORS[f].n, t && ADS_TECHNIQUES[t].n].filter(Boolean).join(" + ") || undefined,
        layout: clean(h.layout, 20).split(/[:( ]/)[0] || undefined,
        accent: clean(h.accent, 12).split(/[ (]/)[0] || undefined, pos: ["top", "middle", "bottom"].includes(h.pos) ? h.pos : undefined, style: clean(h.style, 14).split(/[ (]/)[0] || undefined,
        photo: !prompt && Number.isInteger(Number(h.photo)) && Number(h.photo) >= 0 && Number(h.photo) < x.photos.length ? Number(h.photo) : undefined,
        imagePrompt: prompt || undefined,
      };
    }).filter((h: { h: string }) => h.h);
    if (!hooks.length) throw new Error("parse");
    return jsonAuth(req, { hooks });
  } catch (e) {
    return jsonAuth(req, { error: String((e as Error).message) === "answer" ? "The AI writer didn't answer. Please try again." : "The AI writer's answer didn't come through right. Please try again." }, 502);
  }
}

// POST {prompt}  Admins. An AI background image (OpenAI), returned as a data URL. Needs the OPENAI_API_KEY secret.
async function route_ads_image(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "ads");
  if (!me) return jsonAuth(req, { error: "You don't have the Ads menu." }, 403);
  const key = Deno.env.get("OPENAI_API_KEY");
  if (!key) return jsonAuth(req, { error: "AI images aren't switched on yet. Add an OPENAI_API_KEY secret in Supabase." }, 400);
  const b = await req.json().catch(() => ({}));
  const prompt = String(b.prompt ?? "").trim().slice(0, 900);
  if (!prompt) return jsonAuth(req, { error: "No image idea came through." }, 400);
  const full = `A photorealistic lifestyle photograph for a hot tub store's ad in British Columbia, Canada. ${prompt} Natural, warm, believable light. Calm empty space in the upper or lower third for a headline. Important: show no hot tub, spa, swim spa or pool of any kind, not even partly; only the setting, the steam, the light and the mood. No text, words, letters, logos, watermarks or people's faces.`;
  // OpenAI renames image models from time to time: try the preferred one, then their always-current alias.
  const models = [Deno.env.get("ADS_IMAGE_MODEL") || "gpt-image-2.5-sunburst", "chatgpt-image-latest"];
  let res: Response | null = null;
  // deno-lint-ignore no-explicit-any
  let out: any = {};
  for (const model of models) {
    res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, prompt: full, size: "1024x1536", quality: "medium", n: 1, output_format: "jpeg", output_compression: 88 }),
    });
    out = await res.json().catch(() => ({}));
    if (res.ok || out?.error?.param !== "model") break;
    console.error("ads-image model", model, String(out?.error?.message ?? ""));
  }
  if (!res) return jsonAuth(req, { error: "The image didn't come through. Please try again." }, 502);
  if (!res.ok) {
    console.error("ads-image", res.status, JSON.stringify(out).slice(0, 800));
    const msg = String(out?.error?.message ?? "");
    if (/verif/i.test(msg)) return jsonAuth(req, { error: "OpenAI needs your organization verified before it will make images. In OpenAI, go to Settings, Organization, General and click Verify." }, 502);
    if (/billing|quota|credit/i.test(msg)) return jsonAuth(req, { error: "OpenAI says there's no credit on the account. Add some under Settings, Billing." }, 502);
    if (/safety|policy/i.test(msg)) return jsonAuth(req, { error: "OpenAI wouldn't make that image. Try a different idea." }, 502);
    return jsonAuth(req, { error: "The image didn't come through. Please try again." }, 502);
  }
  const b64 = out?.data?.[0]?.b64_json;
  if (!b64) return jsonAuth(req, { error: "The image didn't come through. Please try again." }, 502);
  return jsonAuth(req, { image: `data:image/jpeg;base64,${b64}` });
}

// ---- Send to Meta (admins). Needs the META_TOKEN secret: a Business Manager system user token with the Page,
// Instagram account and ad account assigned. Page, Instagram and ad account choices live in settings (meta_*). ----
const GRAPH = () => `https://graph.facebook.com/${Deno.env.get("META_GRAPH_VERSION") || "v23.0"}`;

// deno-lint-ignore no-explicit-any
async function graph(path: string, token: string, params: Record<string, unknown> = {}, method = "GET"): Promise<any> {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) body.set(k, typeof v === "string" ? v : JSON.stringify(v));
  body.set("access_token", token);
  const url = `${GRAPH()}/${path.replace(/^\//, "")}`;
  const res = method === "POST" ? await fetch(url, { method, body }) : await fetch(`${url}?${body}`, { method });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.error) {
    const msg = out?.error?.error_user_msg || out?.error?.message || `Meta error ${res.status}`;
    console.error("meta", path, JSON.stringify(out).slice(0, 800));
    throw new Error(msg);
  }
  return out;
}

async function metaSettings() {
  const db = admin();
  const { data } = await db.from("settings").select("k, v").in("k", ["meta_page_id", "meta_ig_id", "meta_ad_account"]);
  const m: Record<string, string> = {};
  for (const r of data ?? []) m[r.k] = r.v;
  return { page: m.meta_page_id || "", ig: m.meta_ig_id || "", adAccount: m.meta_ad_account || "" };
}

// GET/POST {page_id?, ig_id?, ad_account?}  What's connected, and save which Page, Instagram and ad account to use.
async function route_meta_status(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "ads");
  if (!me) return jsonAuth(req, { error: "You don't have the Ads menu." }, 403);
  const token = Deno.env.get("META_TOKEN");
  if (!token) return jsonAuth(req, { configured: false });
  const b = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  if (req.method === "POST" && me.profile.role !== "admin") return jsonAuth(req, { error: "Only an admin can change the connected Page or ad account." }, 403);
  const db = admin();
  for (const [k, f] of [["meta_page_id", "page_id"], ["meta_ig_id", "ig_id"], ["meta_ad_account", "ad_account"]]) {
    if (b[f] !== undefined) await db.from("settings").upsert({ k, v: String(b[f] ?? "").replace(/[^0-9a-z_]/gi, "").slice(0, 40) });
  }
  try {
    const pages = await graph("me/accounts", token, { fields: "id,name,instagram_business_account{id,username}", limit: 50 });
    const ads = await graph("me/adaccounts", token, { fields: "id,name,currency,account_status", limit: 50 });
    const s = await metaSettings();
    // deno-lint-ignore no-explicit-any
    const pageList = (pages.data ?? []).map((p: any) => ({ id: p.id, name: p.name, ig: p.instagram_business_account ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username } : null }));
    // First time: pick the only Page / Instagram / ad account automatically.
    if (!s.page && pageList.length === 1) {
      s.page = pageList[0].id; await db.from("settings").upsert({ k: "meta_page_id", v: s.page });
      if (pageList[0].ig) { s.ig = pageList[0].ig.id; await db.from("settings").upsert({ k: "meta_ig_id", v: s.ig }); }
    }
    // deno-lint-ignore no-explicit-any
    const adList = (ads.data ?? []).map((a: any) => ({ id: a.id, name: a.name, currency: a.currency, active: a.account_status === 1 }));
    if (!s.adAccount && adList.length === 1) { s.adAccount = adList[0].id; await db.from("settings").upsert({ k: "meta_ad_account", v: s.adAccount }); }
    const savedAud = (await db.from("settings").select("v").eq("k", "meta_audience").maybeSingle()).data?.v;
    return jsonAuth(req, { configured: true, pages: pageList, adAccounts: adList, chosen: s, audience: savedAud ? JSON.parse(savedAud) : DEFAULT_AUDIENCE });
  } catch (e) {
    return jsonAuth(req, { configured: true, error: `Meta said: ${(e as Error).message}` }, 502);
  }
}


// ---- Ad results: what Meta says plus what really happened (leads tagged ?from=fbad, and sales) ----
const AD_RANGES: Record<string, string> = { today: "today", yesterday: "yesterday", "7d": "last_7d", "30d": "last_30d", max: "maximum" };
// deno-lint-ignore no-explicit-any
const actionCount = (row: any, types: string[]) => (row?.actions ?? []).filter((a: any) => types.includes(a.action_type)).reduce((n: number, a: any) => n + Number(a.value || 0), 0);
const LEAD_TYPES = ["offsite_conversion.fb_pixel_lead", "lead"];
const LPV_TYPES = ["landing_page_view"];
function sinceFor(range: string) {
  const now = new Date(); const d = new Date(now.toLocaleString("en-US", { timeZone: "America/Vancouver" }));
  d.setHours(0, 0, 0, 0);
  if (range === "7d") d.setDate(d.getDate() - 6);
  else if (range === "yesterday") d.setDate(d.getDate() - 1);
  else if (range === "30d") d.setDate(d.getDate() - 29);
  else if (range === "max") return new Date("2020-01-01T00:00:00Z");
  // back to UTC: Vancouver midnight
  return new Date(d.getTime() + (now.getTime() - new Date(now.toLocaleString("en-US", { timeZone: "America/Vancouver" })).getTime()));
}

// The numbers behind Ad results and the daily email.
// deno-lint-ignore no-explicit-any
async function adStats(range: string, canEdit: boolean): Promise<any> {
  const token = Deno.env.get("META_TOKEN");
  const s = await metaSettings();
  if (!token || !s.adAccount) return { configured: false };
  const act = s.adAccount.startsWith("act_") ? s.adAccount : `act_${s.adAccount}`;
  const db = admin();
  try {
    const fields = "campaign_id,campaign_name,adset_id,ad_id,ad_name,spend,reach,impressions,frequency,inline_link_clicks,ctr,actions";
    const [camps, adIns, total, life] = await Promise.all([
      graph(`${act}/campaigns`, token, { fields: "id,name,status,effective_status,created_time,adsets.limit(20){id,name,status,effective_status,daily_budget},ads.limit(30){id,name,status,effective_status,adset_id,creative{body,title}}", limit: 50 }),
      graph(`${act}/insights`, token, { level: "ad", fields, date_preset: AD_RANGES[range], limit: 200 }),
      graph(`${act}/insights`, token, { fields: "spend,reach,impressions,inline_link_clicks,actions", date_preset: AD_RANGES[range] }),
      graph(`${act}/insights`, token, { fields: "spend", date_preset: "maximum" }),
    ]);
    const plat = await graph(`${act}/insights`, token, { fields: "spend,reach,impressions,inline_link_clicks,actions", breakdowns: "publisher_platform", date_preset: AD_RANGES[range] }).catch(() => ({ data: [] }));
    // deno-lint-ignore no-explicit-any
    const byAd: Record<string, any> = {};
    for (const r of adIns.data ?? []) byAd[r.ad_id] = r;
    // deno-lint-ignore no-explicit-any
    const num = (r: any, k: string) => Number(r?.[k] || 0);
    // deno-lint-ignore no-explicit-any
    const stat = (r: any) => ({ spend: num(r, "spend"), reach: num(r, "reach"), impressions: num(r, "impressions"), clicks: num(r, "inline_link_clicks"), visits: actionCount(r, LPV_TYPES), leads: actionCount(r, LEAD_TYPES), frequency: num(r, "frequency") });
    // deno-lint-ignore no-explicit-any
    const campaigns = (camps.data ?? []).map((c: any) => {
      // deno-lint-ignore no-explicit-any
      const ads = (c.ads?.data ?? []).map((a: any) => ({ id: a.id, name: a.name, status: a.status, effective: a.effective_status, adset: a.adset_id, headline: a.creative?.title || "", text: a.creative?.body || "", ...stat(byAd[a.id]) }));
      const sum = (k: string) => ads.reduce((n: number, a: Record<string, number>) => n + (a[k] || 0), 0);
      // deno-lint-ignore no-explicit-any
      const adsets = (c.adsets?.data ?? []).map((x: any) => ({ id: x.id, name: x.name, status: x.status, effective: x.effective_status, budget: x.daily_budget ? Number(x.daily_budget) / 100 : null }));
      return { id: c.id, name: c.name, status: c.status, effective: c.effective_status, created: c.created_time, adsets, ads,
        spend: sum("spend"), impressions: sum("impressions"), clicks: sum("clicks"), visits: sum("visits"), leads: sum("leads"),
        budget: adsets.reduce((n: number, x: { budget: number | null; status: string }) => n + (x.status === "ACTIVE" && x.budget ? x.budget : 0), 0) };
    });

    // What really happened: Find your Zen leads from ?from=fbad links, and who went on to buy.
    const since = sinceFor(range).toISOString();
    let lq = db.from("leads").select("id, first_name, last_name, email, created_at, answers").gte("created_at", since);
    if (range === "yesterday") lq = lq.lt("created_at", sinceFor("today").toISOString());
    const { data: leads } = await lq.order("created_at", { ascending: false }).limit(500);
    // deno-lint-ignore no-explicit-any
    const adLeads = (leads ?? []).filter((l: any) => String(l.answers?.source ?? "").includes("fbad"));
    // deno-lint-ignore no-explicit-any
    const emails = [...new Set(adLeads.map((l: any) => String(l.email || "").toLowerCase()).filter(Boolean))];
    // deno-lint-ignore no-explicit-any
    let sold: any[] = [];
    // The steps between lead and sale, marked by the team on each customer.
    // deno-lint-ignore no-explicit-any
    const steps = new Map<string, any>();
    if (emails.length) {
      const { data: custs } = await db.from("customers").select("id, email, qualified_at, visit_booked_at, visit_held_at").in("email", emails);
      // deno-lint-ignore no-explicit-any
      for (const c of custs ?? []) steps.set(String(c.email || "").toLowerCase(), c as any);
      // deno-lint-ignore no-explicit-any
      const ids = (custs ?? []).map((c: any) => c.id);
      if (ids.length) {
        const { data: sales } = await db.from("sales").select("id, number, total, status, customer_id, customers(name, email)").in("customer_id", ids).not("status", "in", "(draft,cancelled)");
        sold = sales ?? [];
      }
    }
    // deno-lint-ignore no-explicit-any
    const soldEmails = new Set(sold.map((x: any) => String(x.customers?.email || "").toLowerCase()));
    const stepOf = (email: string) => steps.get(String(email || "").toLowerCase()) || {};
    // deno-lint-ignore no-explicit-any
    const countStep = (k: string) => emails.filter((e: any) => stepOf(e)[k] || soldEmails.has(e)).length;

    // The ad fund: a set amount from every tub sold since the fund started, minus everything spent on ads since then.
    const { data: fs } = await db.from("settings").select("k, v").in("k", ["ad_fund_per_tub", "ad_fund_start", "ad_fund_added"]);
    const f: Record<string, string> = {}; for (const r of fs ?? []) f[r.k] = r.v;
    const perTub = Number(f.ad_fund_per_tub || 1500), start = f.ad_fund_start || "2026-11-27";
    const { count: tubs } = await db.from("sales").select("id", { count: "exact", head: true }).gte("customer_signed_at", start + "T00:00:00-08:00").not("status", "in", "(draft,cancelled)");
    const spentSince = Number((await graph(`${act}/insights`, token, { fields: "spend", time_range: { since: start, until: new Date().toISOString().slice(0, 10) } })).data?.[0]?.spend || 0);

    const t = total.data?.[0];
    const lastAdvice = (await db.from("settings").select("v").eq("k", "ads_advice_last").maybeSingle()).data?.v;
    return {
      configured: true, range, account: act, advice: lastAdvice ? JSON.parse(lastAdvice) : null,
      totals: { ...stat(t), lifetime: Number(life.data?.[0]?.spend || 0) },
      // deno-lint-ignore no-explicit-any
      ours: { leads: adLeads.length, qualified: countStep("qualified_at"), visitsBooked: countStep("visit_booked_at"), visitsHeld: countStep("visit_held_at"), sales: sold.length, revenue: sold.reduce((n: number, x: any) => n + Number(x.total || 0), 0),
        // deno-lint-ignore no-explicit-any
        list: adLeads.slice(0, 50).map((l: any) => ({ name: [l.first_name, l.last_name].filter(Boolean).join(" "), when: l.created_at, bought: soldEmails.has(String(l.email || "").toLowerCase()), step: stepOf(l.email).visit_held_at ? "Visited" : stepOf(l.email).visit_booked_at ? "Visit booked" : stepOf(l.email).qualified_at ? "Qualified" : "", where: String(l.answers?.source ?? "") })) },
      fund: { perTub, start, tubs: tubs ?? 0, earned: (tubs ?? 0) * perTub, added: Number(f.ad_fund_added || 0), spent: spentSince,
        left: (tubs ?? 0) * perTub + Number(f.ad_fund_added || 0) - spentSince, canEdit },
      campaigns,
      // deno-lint-ignore no-explicit-any
      platforms: (plat.data ?? []).map((r: any) => ({ platform: r.publisher_platform, ...stat(r) })).filter((r: any) => r.impressions > 0),
      manager: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${act.replace("act_", "")}`,
    };
  } catch (e) {
    return { configured: true, error: `Meta said: ${(e as Error).message}` };
  }
}

// GET ?range=today|7d|30d|max
async function route_ads_stats(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "adresults");
  if (!me) return jsonAuth(req, { error: "You don't have the Ad results menu." }, 403);
  const q = new URL(req.url).searchParams.get("range") || "7d";
  const out = await adStats(AD_RANGES[q] ? q : "7d", me.profile.role === "admin");
  return jsonAuth(req, out, out.error ? 502 : 200);
}


// Turning a campaign on means its ad sets and ads too; otherwise Meta shows it as on but nothing runs.
async function setStatusDeep(kind: string, id: string, status: string, token: string) {
  await graph(id, token, { status }, "POST");
  if (kind === "campaign" && status === "ACTIVE") {
    const c = await graph(id, token, { fields: "adsets.limit(50){id,status},ads.limit(100){id,status,effective_status}" });
    // deno-lint-ignore no-explicit-any
    for (const x of c.adsets?.data ?? []) if (x.status !== "ACTIVE" && x.status !== "ARCHIVED" && x.status !== "DELETED") await graph(x.id, token, { status }, "POST");
    // deno-lint-ignore no-explicit-any
    for (const a of c.ads?.data ?? []) if (a.status !== "ACTIVE" && a.status !== "ARCHIVED" && a.status !== "DELETED" && a.effective_status !== "DISAPPROVED") await graph(a.id, token, { status }, "POST");
  }
}

// POST {kind: 'campaign'|'adset'|'ad', id, action: 'pause'|'resume'} or {kind:'adset', id, budget}
//      or {fund: {per_tub, start}} (admins)
async function route_ads_control(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "adresults");
  if (!me) return jsonAuth(req, { error: "You don't have the Ad results menu." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  if (b.add_budget !== undefined) {
    if (me.profile.role !== "admin") return jsonAuth(req, { error: "Only an admin can add to the ad budget." }, 403);
    const amt = Math.round(Number(b.add_budget) * 100) / 100;
    if (!amt || Math.abs(amt) > 50000) return jsonAuth(req, { error: "Enter an amount, like 100." }, 400);
    const cur = Number((await db.from("settings").select("v").eq("k", "ad_fund_added").maybeSingle()).data?.v || 0);
    await db.from("settings").upsert({ k: "ad_fund_added", v: String(Math.round((cur + amt) * 100) / 100) });
    return jsonAuth(req, { ok: true, added: cur + amt });
  }
  if (b.fund) {
    if (me.profile.role !== "admin") return jsonAuth(req, { error: "Only an admin can change the ad fund." }, 403);
    const per = Math.max(0, Math.min(20000, Math.round(Number(b.fund.per_tub) || 0)));
    const start = /^\d{4}-\d{2}-\d{2}$/.test(String(b.fund.start)) ? String(b.fund.start) : "2026-11-27";
    await db.from("settings").upsert([{ k: "ad_fund_per_tub", v: String(per) }, { k: "ad_fund_start", v: start }]);
    return jsonAuth(req, { ok: true });
  }
  const token = Deno.env.get("META_TOKEN");
  const s = await metaSettings();
  if (!token || !s.adAccount) return jsonAuth(req, { error: "Meta isn't connected yet." }, 400);
  const act = s.adAccount.startsWith("act_") ? s.adAccount : `act_${s.adAccount}`;
  const id = String(b.id ?? "").replace(/\D/g, "");
  const kind = ["campaign", "adset", "ad"].includes(b.kind) ? b.kind : "";
  if (!id || !kind) return jsonAuth(req, { error: "Choose a campaign, ad set or ad." }, 400);
  try {
    // Only touch things that belong to our ad account.
    const obj = await graph(id, token, { fields: "account_id,name" });
    if (`act_${obj.account_id}` !== act) return jsonAuth(req, { error: "That isn't in the AquaZen ad account." }, 403);
    if (b.audience !== undefined) {
      if (kind !== "adset") return jsonAuth(req, { error: "The audience is set on the ad set." }, 400);
      const aud = cleanAudience(b.audience);
      if (typeof aud === "string") return jsonAuth(req, { error: aud }, 400);
      await graph(id, token, { targeting: aud.targeting, name: aud.label }, "POST");
      await db.from("meta_sends").insert({ created_by: me.user.id, kind: "audience", headline: obj.name, result: { id, audience: aud.saved } }).then(() => {}, () => {});
      return jsonAuth(req, { ok: true, label: aud.label });
    }
    if (b.budget !== undefined) {
      if (kind !== "adset") return jsonAuth(req, { error: "Budgets are set on the ad set." }, 400);
      const dollars = Math.round(Number(b.budget));
      if (!(dollars >= 5 && dollars <= 500)) return jsonAuth(req, { error: "Choose a daily budget between $5 and $500." }, 400);
      await graph(id, token, { daily_budget: dollars * 100 }, "POST");
      await db.from("meta_sends").insert({ created_by: me.user.id, kind: "budget", headline: obj.name, result: { id, daily_budget: dollars } }).then(() => {}, () => {});
      return jsonAuth(req, { ok: true });
    }
    const status = b.action === "resume" ? "ACTIVE" : b.action === "pause" ? "PAUSED" : "";
    if (!status) return jsonAuth(req, { error: "Pause or resume?" }, 400);
    await setStatusDeep(kind, id, status, token);
    await db.from("meta_sends").insert({ created_by: me.user.id, kind: status === "ACTIVE" ? "resume" : "pause", headline: obj.name, result: { id, kind } }).then(() => {}, () => {});
    return jsonAuth(req, { ok: true });
  } catch (e) {
    return jsonAuth(req, { error: `Meta said: ${(e as Error).message}` }, 502);
  }
}


// ---- Ad advice: Claude reads the results and suggests changes; Shaun taps Apply on the ones he wants ----
// POST {data}  data = the ads-stats result the page is showing (re-checked on apply, never trusted for spending).
async function route_ads_advice(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "adresults");
  if (!me) return jsonAuth(req, { error: "You don't have the Ad results menu." }, 403);
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return jsonAuth(req, { error: "AI advice isn't switched on yet. Add an ANTHROPIC_API_KEY secret in Supabase." }, 400);
  const b = await req.json().catch(() => ({}));
  try { return jsonAuth(req, await adviceFor(key, b.data ?? {})); }
  catch { return jsonAuth(req, { error: "The advice didn't come through. Please try again." }, 502); }
}

// Claude reads the ad results and suggests up to 5 changes. Saved as the latest advice for Ad results.
// deno-lint-ignore no-explicit-any
async function adviceFor(key: string, d: any) {
  // deno-lint-ignore no-explicit-any
  const camps = (d.campaigns ?? []).filter((c: any) => !["ARCHIVED", "DELETED"].includes(c.effective)).slice(0, 12).map((c: any) => ({
    campaign: c.name, campaign_id: c.id, status: c.effective,
    // deno-lint-ignore no-explicit-any
    adsets: (c.adsets ?? []).map((x: any) => ({ adset_id: x.id, name: x.name, status: x.effective, daily_budget: x.budget })),
    // deno-lint-ignore no-explicit-any
    ads: (c.ads ?? []).slice(0, 10).map((a: any) => ({ ad_id: a.id, status: a.effective, headline: String(a.headline || "").slice(0, 200), text: String(a.text || "").slice(0, 900), spend: a.spend, impressions: a.impressions, reach: a.reach, clicks: a.clicks, leads_meta: a.leads, frequency: a.frequency })),
  }));
  const facts = { period: d.range, totals: d.totals, our_leads_from_ads: d.ours?.leads, our_sales_from_ads: d.ours?.sales, ad_fund_left: d.fund?.left, platforms: d.platforms, campaigns: camps };
  const prompt = `You are AquaZen's ad coach. Shaun owns AquaZen, a new hot tub company in Burnaby. He is not a marketer. Read these Facebook and Instagram ad results and tell him, in plain everyday words, how his ads are doing and what to change.

RESULTS (JSON):
${JSON.stringify(facts).slice(0, 14000)}

RULES
- Be honest. If there is too little data to judge (under about 1,000 views or under $10 spent on something), say so and don't recommend changes to it.
- Only recommend changes you can tie to the numbers above. Never invent numbers.
- Budgets: daily budgets between $5 and $500. Never recommend more total daily spend than the ad fund can cover for the next 7 days (ad_fund_left / 7), unless the fund is under $0, in which case keep total spend where it is or lower.
- Only use ids that appear in the results. Budgets change on ad sets (adset_id). Pause or resume campaigns (campaign_id) or ads (ad_id).
- A "copy" change writes new wording for one ad, keeping its picture. Write it in Shaun's voice, following the brand and SCP ad language rules you were given. A headline is under 40 characters. Main text is under 400 characters. No em dashes. Only suggest copy for an ad that has had a fair chance (over about 2,000 views) and gets few clicks, or that people have seen too often (frequency over 3.5).
- At most 5 recommendations, most important first. Fewer is fine. If nothing should change, say so and return no recommendations.
- Explain every "why" in one or two short sentences a non-marketer understands, using the numbers.

Answer with JSON only:
{"grade":"great|good|okay|poor|too_early","headline":"one short sentence: how the ads are doing overall","summary":"two or three plain sentences","recommendations":[{"type":"budget|pause|resume|copy","target_id":"id","target_name":"name","why":"plain reason","new_budget":0,"new_headline":"","new_text":""}]}`;
  const out = await adsClaude(key, [{ type: "text", text: prompt }], 3000);
  // deno-lint-ignore no-explicit-any
  const recs = (Array.isArray(out.recommendations) ? out.recommendations : []).slice(0, 5).filter((r: any) => ["budget", "pause", "resume", "copy"].includes(r.type) && /^\d+$/.test(String(r.target_id)))
    // deno-lint-ignore no-explicit-any
    .map((r: any) => ({ ...r, new_headline: String(r.new_headline || "").replace(/\s*[\u2014\u2013]\s*/g, ", ").slice(0, 80), new_text: String(r.new_text || "").replace(/\s*[\u2014\u2013]\s*/g, ", ").slice(0, 600), why: String(r.why || "").replace(/\s*[\u2014\u2013]\s*/g, ", ") }));
  const advice = { grade: String(out.grade || "too_early"), headline: String(out.headline || "").replace(/\s*[\u2014\u2013]\s*/g, ", "), summary: String(out.summary || "").replace(/\s*[\u2014\u2013]\s*/g, ", "), recommendations: recs, at: new Date().toISOString(), range: d.range };
  await admin().from("settings").upsert({ k: "ads_advice_last", v: JSON.stringify(advice) });
  return advice;
}

// POST {rec}  Apply one recommendation. Budgets and pauses go through the same checks as ads-control.
// Copy: a new ad in the same ad set with the new wording and the same picture or video; the old ad is paused.
async function route_ads_apply(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "adresults");
  if (!me) return jsonAuth(req, { error: "You don't have the Ad results menu." }, 403);
  const token = Deno.env.get("META_TOKEN");
  const s = await metaSettings();
  if (!token || !s.adAccount) return jsonAuth(req, { error: "Meta isn't connected yet." }, 400);
  const act = s.adAccount.startsWith("act_") ? s.adAccount : `act_${s.adAccount}`;
  const r = (await req.json().catch(() => ({}))).rec ?? {};
  const id = String(r.target_id ?? "").replace(/\D/g, "");
  if (!id) return jsonAuth(req, { error: "Nothing to change." }, 400);
  const db = admin();
  try {
    const obj = await graph(id, token, { fields: "account_id,name" });
    if (`act_${obj.account_id}` !== act) return jsonAuth(req, { error: "That isn't in the AquaZen ad account." }, 403);
    if (r.type === "budget") {
      const dollars = Math.round(Number(r.new_budget));
      if (!(dollars >= 5 && dollars <= 500)) return jsonAuth(req, { error: "Choose a daily budget between $5 and $500." }, 400);
      await graph(id, token, { daily_budget: dollars * 100 }, "POST");
      await db.from("meta_sends").insert({ created_by: me.user.id, kind: "budget", headline: obj.name, result: { id, daily_budget: dollars, from: "advice" } }).then(() => {}, () => {});
      return jsonAuth(req, { ok: true, done: `Budget for ${obj.name} is now $${dollars} a day.` });
    }
    if (r.type === "pause" || r.type === "resume") {
      const status = r.type === "resume" ? "ACTIVE" : "PAUSED";
      const isCamp = await graph(id, token, { fields: "objective" }).then((x) => !!x.objective, () => false);
      await setStatusDeep(isCamp ? "campaign" : "ad", id, status, token);
      await db.from("meta_sends").insert({ created_by: me.user.id, kind: r.type, headline: obj.name, result: { id, from: "advice" } }).then(() => {}, () => {});
      return jsonAuth(req, { ok: true, done: `${obj.name} is ${status === "ACTIVE" ? "turned on" : "paused"}.` });
    }
    if (r.type === "copy") {
      const headline = String(r.new_headline || "").replace(/\s*[\u2014\u2013]\s*/g, ", ").trim().slice(0, 80);
      const message = String(r.new_text || "").replace(/\s*[\u2014\u2013]\s*/g, ", ").trim().slice(0, 600);
      if (!headline || !message) return jsonAuth(req, { error: "The new wording is missing." }, 400);
      const ad = await graph(id, token, { fields: "name,status,adset_id,creative{object_story_spec}" });
      const old = ad.creative?.object_story_spec ?? {};
      // deno-lint-ignore no-explicit-any
      const story: any = { page_id: old.page_id };
      if (old.instagram_user_id) story.instagram_user_id = old.instagram_user_id;
      if (old.instagram_actor_id) story.instagram_actor_id = old.instagram_actor_id;
      if (old.video_data) {
        const v = old.video_data;
        story.video_data = { video_id: v.video_id, message, title: headline, call_to_action: v.call_to_action };
        if (v.image_hash) story.video_data.image_hash = v.image_hash; else if (v.image_url) story.video_data.image_url = v.image_url;
      } else if (old.link_data) {
        const l = old.link_data;
        story.link_data = { link: l.link, message, name: headline, call_to_action: l.call_to_action };
        if (l.image_hash) story.link_data.image_hash = l.image_hash; else if (l.picture) story.link_data.picture = l.picture;
      } else return jsonAuth(req, { error: "This ad's format can't be copied here. Change it in Ads Manager." }, 400);
      const cr = await graph(`${act}/adcreatives`, token, { name: `AquaZen: ${headline}`, object_story_spec: story }, "POST");
      const day = new Date().toISOString().slice(0, 10);
      const nu = await graph(`${act}/ads`, token, { name: `${headline} (${day})`, adset_id: ad.adset_id, creative: { creative_id: cr.id }, status: ad.status === "ACTIVE" ? "ACTIVE" : "PAUSED" }, "POST");
      if (ad.status === "ACTIVE") await graph(id, token, { status: "PAUSED" }, "POST");
      await db.from("meta_sends").insert({ created_by: me.user.id, kind: "copy", headline, result: { old_ad: id, new_ad: nu.id, from: "advice" } }).then(() => {}, () => {});
      return jsonAuth(req, { ok: true, done: ad.status === "ACTIVE" ? `New wording is running. The old ad is paused. Meta may take a little while to review it.` : `New ad made with the new wording. It's paused, like the old one, until you turn it on.` });
    }
    return jsonAuth(req, { error: "Unknown change." }, 400);
  } catch (e) {
    return jsonAuth(req, { error: `Meta said: ${(e as Error).message}` }, 502);
  }
}


// ---- Ad audience and buttons (Ad studio) ----
// Buttons Meta allows: website ads (traffic) and Messenger ads (click to message).
const WEB_CTAS = ["LEARN_MORE", "SHOP_NOW", "BOOK_TRAVEL", "GET_QUOTE", "CONTACT_US", "SIGN_UP", "GET_OFFER", "APPLY_NOW", "SUBSCRIBE"];
const MSG_CTAS = ["MESSAGE_PAGE", "LEARN_MORE", "SHOP_NOW"];
const SHOWROOM = { latitude: 49.2245, longitude: -122.9932 };
const DEFAULT_AUDIENCE = { age_min: 30, age_max: 65, showroom_km: 60, cities: [] as { key: string; name: string; radius: number }[], exclude: [] as { key: string; name: string }[] };
// deno-lint-ignore no-explicit-any
function cleanAudience(a: any) {
  const x = a && typeof a === "object" ? a : DEFAULT_AUDIENCE;
  const age_min = Math.max(18, Math.min(65, Math.round(Number(x.age_min) || 30)));
  const age_max = Math.max(age_min, Math.min(65, Math.round(Number(x.age_max) || 65)));
  const showroom_km = Math.max(0, Math.min(80, Math.round(Number(x.showroom_km) || 0)));
  // deno-lint-ignore no-explicit-any
  const cities = (Array.isArray(x.cities) ? x.cities : []).slice(0, 25).map((c: any) => ({ key: String(c.key ?? "").replace(/\D/g, ""), name: String(c.name ?? "").slice(0, 80), radius: Math.max(17, Math.min(80, Math.round(Number(c.radius) || 25))) })).filter((c: { key: string }) => c.key);
  if (!showroom_km && !cities.length) return "Choose at least one place: the area around the showroom or a city.";
  // Cities to leave out (their whole city area), e.g. Surrey inside a big circle around Burnaby.
  // deno-lint-ignore no-explicit-any
  const exclude = (Array.isArray(x.exclude) ? x.exclude : []).slice(0, 25).map((c: any) => ({ key: String(c.key ?? "").replace(/\D/g, ""), name: String(c.name ?? "").slice(0, 80) })).filter((c: { key: string }) => c.key);
  const geo: Record<string, unknown> = {};
  if (showroom_km) geo.custom_locations = [{ ...SHOWROOM, radius: Math.max(1, showroom_km), distance_unit: "kilometer" }];
  if (cities.length) geo.cities = cities.map((c: { key: string; radius: number }) => ({ key: c.key, radius: c.radius, distance_unit: "kilometer" }));
  const where = [showroom_km ? `${showroom_km} km around Burnaby` : "", ...cities.map((c: { name: string }) => c.name.split(",")[0])].filter(Boolean).join(", ");
  const not = exclude.length ? ` (not ${exclude.map((c: { name: string }) => c.name.split(",")[0]).join(", ")})` : "";
  const targeting: Record<string, unknown> = { geo_locations: geo, age_min, age_max, targeting_automation: { advantage_audience: 0 } };
  if (exclude.length) targeting.excluded_geo_locations = { cities: exclude.map((c: { key: string }) => ({ key: c.key })) };
  return {
    targeting,
    label: `${where.slice(0, 100)}${not.slice(0, 80)}, ${age_min} to ${age_max === 65 ? "65+" : age_max}`,
    saved: { age_min, age_max, showroom_km, cities, exclude },
  };
}

// GET ?q=  Find Canadian cities for the ad audience.
async function route_meta_geo(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "ads");
  if (!me) return jsonAuth(req, { error: "You don't have the Ads menu." }, 403);
  const token = Deno.env.get("META_TOKEN");
  const q = (new URL(req.url).searchParams.get("q") || "").trim().slice(0, 60);
  if (!token || q.length < 2) return jsonAuth(req, { places: [] });
  try {
    const r = await graph("search", token, { type: "adgeolocation", q, location_types: ["city"], country_code: "CA", limit: 8 });
    // deno-lint-ignore no-explicit-any
    return jsonAuth(req, { places: (r.data ?? []).map((p: any) => ({ key: String(p.key), name: [p.name, p.region].filter(Boolean).join(", ") })) });
  } catch (e) {
    return jsonAuth(req, { error: `Meta said: ${(e as Error).message}` }, 502);
  }
}


// ---- Daily ad report: a branded email at 7:30 pm Vancouver time (today so far) and 7:30 am (all of yesterday) ----
// pg_cron calls ads-daily at 02:30, 03:30, 14:30 and 15:30 UTC; only the calls that land at 7 pm or 7 am local send
// (works through daylight saving), once each a day. An admin can also send it now from Ad results ({now: true}).
// Same rule of thumb as rate() in assets/js/adresults.js. Keep them in step.
// deno-lint-ignore no-explicit-any
// The headline rating for the whole account: judged on leads and what each lead costs, never on clicks.
// Clicks are cheap and easy (Audience Network junk taps especially), so a click-based score sat on "Excellent"
// while no one was converting. Leads, and sales above all, are what we're paying for. (Dec 23, 2026, Shaun.)
function overallRate(t: any, leads: number, sales = 0) {
  const views = t.impressions || 0, spend = t.spend || 0;
  if (views < 1000 && spend < 10) return { n: 0, word: "Too early", tone: "wait", say: "Not enough people have seen them yet to judge." };
  if (sales > 0) return { n: 5, word: "Excellent", tone: "ok", say: `${sales} sale${sales > 1 ? "s" : ""} from the ads. That's what we're after.` };
  if (leads <= 0) {
    return spend >= 20
      ? { n: 1, word: "Not working", tone: "bad", say: `${cad(spend, true)} spent and no leads yet. Plenty of clicks, but nobody is leaving their details.` }
      : { n: 2, word: "Weak", tone: "wait", say: "Clicks are coming in, but no leads yet." };
  }
  const cpl = spend / leads;
  const n = cpl <= 40 ? 5 : cpl <= 80 ? 4 : cpl <= 150 ? 3 : cpl <= 300 ? 2 : 1;
  const words = ["", "Not working", "Weak", "Good", "Great", "Excellent"];
  const say = n >= 4
    ? `${leads} lead${leads > 1 ? "s" : ""} at ${cad(cpl, true)} each. Working well.`
    : n === 3
    ? `${leads} lead${leads > 1 ? "s" : ""} at ${cad(cpl, true)} each. Not bad.`
    : `${leads} lead${leads > 1 ? "s" : ""}, but at ${cad(cpl, true)} each they're expensive. Few people leave details.`;
  return { n, word: words[n], tone: n >= 3 ? "ok" : n === 2 ? "wait" : "bad", say };
}
// Per-ad / per-platform dots: a quick engagement guide (do people tap it, is it getting tired), not the verdict.
function rateAd(x: any, ourLeads?: number) {
  const views = x.impressions || 0, taps = x.clicks || 0, spend = x.spend || 0, leads = ourLeads ?? (x.leads || 0);
  if (views < 1000 && spend < 10) return { n: 0, word: "Too early", tone: "wait", say: "Not enough people have seen it yet to judge." };
  const tapRate = views ? taps / views * 100 : 0, cost = taps ? spend / taps : null;
  let n = tapRate >= 1.5 ? 4 : tapRate >= 0.9 ? 3 : tapRate >= 0.5 ? 2 : 1;
  if (cost != null && cost > 3) n--;
  if (leads > 0) n++;
  if (x.frequency > 3.5) n--;
  n = Math.max(1, Math.min(5, n));
  const words = ["", "Not working", "Weak", "Good", "Great", "Excellent"];
  const say = n >= 4 ? "People who see it want to know more." : n === 3 ? "Doing its job. Fresh wording could make it better." : n === 2 ? "Most people scroll past it." : "Very few people tap it.";
  return { n, word: words[n], tone: n >= 3 ? "ok" : n === 2 ? "wait" : "bad", say: say + (x.frequency > 3.5 ? ` People have seen it ${x.frequency.toFixed(1)} times, so it's getting tired.` : "") };
}

const AZ_COLORS = ["#ca3432", "#f78800", "#f0bf33", "#c5cf99", "#6eaa8f", "#347c6e"];
const TONE: Record<string, [string, string]> = { ok: ["#e3f1ea", "#347c6e"], wait: ["#fdf3d6", "#8a6100"], bad: ["#fbe3e1", "#ca3432"] };
const PLATFORM_NAME: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", audience_network: "Other apps", messenger: "Messenger", threads: "Threads" };
const cad = (n: number, cents = false) => "$" + Number(n || 0).toLocaleString("en-CA", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
const pill = (word: string, tone: string, n = 0) => {
  const [bg, fg] = TONE[tone] ?? TONE.wait;
  const dots = n ? `<span style="letter-spacing:1px">${"&#9679;".repeat(n)}<span style="opacity:.25">${"&#9679;".repeat(5 - n)}</span></span>&nbsp; ` : "";
  return `<span style="display:inline-block;background:${bg};color:${fg};font-weight:700;font-size:13px;padding:4px 11px;border-radius:999px;white-space:nowrap">${dots}${escapeHtml(word)}</span>`;
};
const tileCell = (label: string, value: string, note: string) =>
  `<td width="33%" valign="top" style="padding:6px"><div style="background:#f5f5f7;border-radius:14px;padding:14px 12px">
  <div style="font-size:12px;color:#6e6e73;font-weight:600">${label}</div><div style="font-size:24px;font-weight:700;letter-spacing:-0.02em;margin-top:2px">${value}</div>
  <div style="font-size:12px;color:#6e6e73;margin-top:2px">${note}</div></div></td>`;

// deno-lint-ignore no-explicit-any
// Who came to the website from a tagged link (site_visits, filled by menu.js): today and the last 7 days,
// grouped by Marketplace listing, group posts, Messenger chats with Noah and ads.
function srcLabel(s: string): { group: string; name: string } {
  const cap = (x: string) => x.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  if (s.startsWith("fbmp")) return { group: "Marketplace", name: s.length > 5 ? cap(s.slice(5)) : "Marketplace" };
  if (s.startsWith("fbgrp")) return { group: "Group posts", name: s.length > 6 ? `Group post: ${cap(s.slice(6))}` : "Group posts" };
  if (s === "noah") return { group: "Messenger (Noah)", name: "Links Noah sent" };
  if (s.startsWith("fbad")) return { group: "Ads", name: "Facebook and Instagram ads" };
  return { group: "Other links", name: cap(s) };
}
async function visitsSection(section: (t: string) => string, day?: string, dayWord = "today"): Promise<string> {
  const today = day ?? new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
  const from = new Date(Date.now() - 6 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
  const { data } = await admin().from("site_visits").select("day, vid, src, page, seconds").gte("day", from).limit(5000);
  const rows = data ?? [];
  // deno-lint-ignore no-explicit-any
  const by: Record<string, { today: Set<string>; week: Set<string>; pres: Set<string>; secs: Record<string, number> }> = {};
  // deno-lint-ignore no-explicit-any
  rows.forEach((r: any) => {
    const k = r.src;
    const b = by[k] ??= { today: new Set(), week: new Set(), pres: new Set(), secs: {} };
    b.week.add(r.vid);
    if (r.day === today) b.today.add(r.vid);
    if (String(r.page).startsWith("/how-we-deliver-zen")) b.pres.add(r.vid);
    b.secs[r.vid] = (b.secs[r.vid] ?? 0) + (r.seconds ?? 0);
  });
  const keys = Object.keys(by).sort((a, b) => by[b].week.size - by[a].week.size || a.localeCompare(b));
  let h = section("Who came to the website");
  if (!keys.length) {
    return h + `<p style="margin:0;color:#6e6e73">No one has opened a Marketplace, group post, Messenger or ad link yet this week.</p>`;
  }
  const allToday = new Set<string>(), allWeek = new Set<string>();
  keys.forEach((k) => { by[k].today.forEach((v) => allToday.add(v)); by[k].week.forEach((v) => allWeek.add(v)); });
  h += `<p style="margin:0 0 10px">${allToday.size} ${allToday.size === 1 ? "person" : "people"} ${dayWord}, ${allWeek.size} this week, from your listings, posts, chats and ads.</p>`;
  const mins = (s: number) => s < 60 ? `${Math.round(s)} sec` : `${Math.round(s / 60)} min`;
  h += `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;border-collapse:collapse">
<tr style="color:#6e6e73;font-size:12px;text-transform:uppercase;letter-spacing:.05em"><td style="padding:6px 0">Where from</td><td align="right">${dayWord === "today" ? "Today" : "Yesterday"}</td><td align="right">7 days</td><td align="right">Saw the presentation</td><td align="right">Avg time</td></tr>`;
  let lastGroup = "";
  for (const k of keys) {
    const b = by[k], l = srcLabel(k);
    if (l.group !== lastGroup) { h += `<tr><td colspan="5" style="padding:12px 0 2px;font-weight:700">${escapeHtml(l.group)}</td></tr>`; lastGroup = l.group; }
    const avg = Object.values(b.secs).reduce((a, c) => a + c, 0) / Math.max(1, b.week.size);
    h += `<tr style="border-top:1px solid #e8e8ed"><td style="padding:6px 0">${escapeHtml(l.name)}</td><td align="right">${b.today.size}</td><td align="right">${b.week.size}</td><td align="right">${b.pres.size}</td><td align="right">${mins(avg)}</td></tr>`;
  }
  h += `</table><p style="font-size:13px;color:#6e6e73;margin:8px 0 0">Counted from the tagged links in your listings, group posts, Noah's messages and ads. One person counts once per day, however many pages they open.</p>`;
  return h;
}

// How far people get through the presentation (pres_runs, filled by how.js): today and the last 7 days.
// Sales and money (Dec 9, 2026, Shaun): hot tubs sold, total sales, deposits and balances collected, and profit,
// for the report's day, the last 7 days and since we opened. Profit is price before tax less true cost,
// add-on costs, freight, delivery and other costs and commission (the pad is never a cost, same as Financials).
async function salesSection(section: (t: string) => string, morning: boolean): Promise<string> {
  const { data } = await admin().from("sales")
    .select("status, customer_signed_at, deposit, deposit_paid_at, balance, balance_paid_at, hot_tub_value, sauna_total, extras_total, delivery_fee, sale_costs(product_cost, sauna_cost, warehouse_shipping, delivery_cost, other_costs, extras_cost, commission)")
    .neq("status", "cancelled").range(0, 4999);
  const rows = data ?? [];
  const dayStart = sinceFor(morning ? "yesterday" : "today").getTime();
  const dayEnd = morning ? sinceFor("today").getTime() : Date.now() + 60e3;
  const weekStart = sinceFor("7d").getTime() - (morning ? 864e5 : 0);
  const n = (x: unknown) => Number(x) || 0;
  // deno-lint-ignore no-explicit-any
  const rev = (r: any) => n(r.hot_tub_value) + n(r.sauna_total) + n(r.extras_total) + n(r.delivery_fee);
  // deno-lint-ignore no-explicit-any
  const cost = (r: any) => { const c = Array.isArray(r.sale_costs) ? r.sale_costs[0] : r.sale_costs; return c ? n(c.product_cost) + n(c.sauna_cost) + n(c.warehouse_shipping) + n(c.delivery_cost) + n(c.other_costs) + n(c.extras_cost) + n(c.commission) : 0; };
  const inR = (t: string | null, a: number, b: number) => { if (!t) return false; const x = new Date(t).getTime(); return x >= a && x < b; };
  const sold = ["signed", "deposit_paid", "delivery_scheduled", "delivered"];
  const calc = (a: number, b: number) => {
    // deno-lint-ignore no-explicit-any
    const s = rows.filter((r: any) => sold.includes(r.status) && inR(r.customer_signed_at, a, b));
    return {
      count: s.length,
      sales: s.reduce((t, r) => t + rev(r), 0),
      profit: s.reduce((t, r) => t + rev(r) - cost(r), 0),
      // deno-lint-ignore no-explicit-any
      deposits: rows.filter((r: any) => inR(r.deposit_paid_at, a, b)).reduce((t, r) => t + n(r.deposit), 0),
      // deno-lint-ignore no-explicit-any
      balances: rows.filter((r: any) => inR(r.balance_paid_at, a, b)).reduce((t, r) => t + n(r.balance), 0),
    };
  };
  const now = Date.now() + 60e3, d = calc(dayStart, dayEnd), w = calc(weekStart, dayEnd), all = calc(0, now);
  const line = (name: string, f: (x: typeof d) => string, bold = false) => `<tr style="border-top:1px solid #e8e8ed${bold ? ";font-weight:700" : ""}"><td style="padding:7px 0">${name}</td><td align="right">${f(d)}</td><td align="right" style="padding-left:14px">${f(w)}</td><td align="right" style="padding-left:14px">${f(all)}</td></tr>`;
  return section("Sales and money") + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;border-collapse:collapse">
<tr style="color:#6e6e73;font-size:12px;text-transform:uppercase;letter-spacing:.05em"><td style="padding:6px 0"></td><td align="right">${morning ? "Yesterday" : "Today"}</td><td align="right" style="padding-left:14px">7 days</td><td align="right" style="padding-left:14px">Since we opened</td></tr>` +
    line("Hot tubs sold", (x) => String(x.count)) +
    line("Total sales", (x) => cad(x.sales)) +
    line("Deposits collected", (x) => cad(x.deposits)) +
    line("Balances collected", (x) => cad(x.balances)) +
    line("Profit created", (x) => cad(x.profit), true) +
    `</table><p style="margin:6px 0 0;font-size:13px;color:#6e6e73">Sales and profit count the day the customer signed, before GST and PST. Profit is after every cost and commission.</p>`;
}

async function funnelSection(section: (t: string) => string, day?: string, dayWord = "today"): Promise<string> {
  const today = day ?? new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
  const from = new Date(Date.now() - 6 * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
  // Supabase returns at most 1,000 rows a request, so page through the week (Dec 9, 2026: the cap hid today's rows,
  // so "today" always read 0).
  // deno-lint-ignore no-explicit-any
  const all: any[] = [];
  for (let off = 0; off < 50000; off += 1000) {
    const { data } = await admin().from("pres_runs").select("day, src, furthest, form_sent, booked_visit, fz_step, fz_answers").gte("day", from).order("day").range(off, off + 999);
    if (!data?.length) break;
    all.push(...data);
    if (data.length < 1000) break;
  }
  // /zen/ landing page visits are their own rows (src zl-...): count them separately so they don't pad "Opened it".
  // deno-lint-ignore no-explicit-any
  const isLp = (r: any) => String(r.src ?? "").startsWith("zl-");
  // The Find your Zen page (src fz-..., Dec 14, 2026) has its own table too: fz_step is the question number reached, 9 = saw their hot tubs.
  // deno-lint-ignore no-explicit-any
  const isFz = (r: any) => String(r.src ?? "").startsWith("fz-");
  const lp = all.filter(isLp), fzp = all.filter(isFz), rows = all.filter((r) => !isLp(r) && !isFz(r));
  let lph = "";
  if (lp.length) {
    // deno-lint-ignore no-explicit-any
    const lt = lp.filter((r: any) => r.day === today);
    // deno-lint-ignore no-explicit-any
    const q = (l: any[], n: number) => l.filter((r) => (r.fz_step ?? 0) >= n).length, pl = (l: any[]) => l.filter((r) => (r.furthest ?? 0) >= 1).length;
    lph = section("The ad landing page (/zen/)") + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;border-collapse:collapse">
<tr style="color:#6e6e73;font-size:12px;text-transform:uppercase;letter-spacing:.05em"><td style="padding:6px 0">Step</td><td align="right">${dayWord === "today" ? "Today" : "Yesterday"}</td><td align="right" style="padding-left:14px">7 days</td></tr>` +
      [["Landed on it", lt.length, lp.length], ["Started the questions", q(lt, 1), q(lp, 1)], ["Saw their hot tubs", q(lt, 6), q(lp, 6)], ["Pressed play on the presentation", pl(lt), pl(lp)]]
        .map(([n, a, b]) => `<tr style="border-top:1px solid #e8e8ed"><td style="padding:6px 0">${n}</td><td align="right">${a}</td><td align="right" style="padding-left:14px">${b}</td></tr>`).join("") + `</table>`;
  }
  if (fzp.length) {
    // deno-lint-ignore no-explicit-any
    const ft = fzp.filter((r: any) => r.day === today);
    // deno-lint-ignore no-explicit-any
    const q = (l: any[], n: number) => l.filter((r) => (r.fz_step ?? 0) >= n).length;
    // Save my two: leads saved on Your hot tub, by the headline they saw.
    const since = new Date(from + "T00:00:00-08:00").toISOString();
    const { data: sv } = await admin().from("leads").select("created_at, answers").gte("created_at", since);
    // deno-lint-ignore no-explicit-any
    const saves = (sv ?? []).filter((l: any) => l.answers?.save_v);
    // deno-lint-ignore no-explicit-any
    const sToday = saves.filter((l: any) => new Date(l.created_at).toLocaleDateString("en-CA", { timeZone: "America/Vancouver" }) === today);
    lph += section("The Find your Zen page") + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;border-collapse:collapse">
<tr style="color:#6e6e73;font-size:12px;text-transform:uppercase;letter-spacing:.05em"><td style="padding:6px 0">Step</td><td align="right">${dayWord === "today" ? "Today" : "Yesterday"}</td><td align="right" style="padding-left:14px">7 days</td></tr>` +
      [["Landed on it", ft.length, fzp.length], ["Answered a question", q(ft, 2), q(fzp, 2)], ["Saw their hot tubs", q(ft, 9), q(fzp, 9)], ["Saved their two (a lead)", sToday.length, saves.length]]
        .map(([n, a, b]) => `<tr style="border-top:1px solid #e8e8ed"><td style="padding:6px 0">${n}</td><td align="right">${a}</td><td align="right" style="padding-left:14px">${b}</td></tr>`).join("") + `</table>`;
    if (saves.length) {
      const HEAD: Record<string, string> = { coupon: "Take $500 off your hot tub", lock: "Lock in today's price and package", guide: "The right hot tub, with Shaun and Tovi", package: "Keep today's package (old)", assess: "Free delivery assessment (old)", all: "Everything that comes with them (old)", time: "Your time is valuable (old)" };
      const by: Record<string, number> = {};
      // deno-lint-ignore no-explicit-any
      saves.forEach((l: any) => { by[l.answers.save_v] = (by[l.answers.save_v] ?? 0) + 1; });
      lph += `<p style="margin:8px 0 0;font-size:15px">Saves by headline this week: ${Object.entries(by).map(([k, n]) => `<b>${escapeHtml(HEAD[k] ?? k)}</b> ${n}`).join(", ")}.</p>`;
    }
  }
  if (!rows.length) return lph + section("The presentation") + `<p style="margin:0;color:#6e6e73">No one has opened the presentation yet this week.</p>`;
  const STEPS = ["Opened it", "Your Zen", "Peace of mind", "Massage", "Clear water", "Warm every night", "Why AquaZen", "Reached Find my hot tub"];
  // deno-lint-ignore no-explicit-any
  const count = (list: any[], k: number) => list.filter((r) => r.furthest >= k).length;
  // deno-lint-ignore no-explicit-any
  const t = rows.filter((r: any) => r.day === today);
  let h = section("How far people got in the presentation");
  h += `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;border-collapse:collapse">
<tr style="color:#6e6e73;font-size:12px;text-transform:uppercase;letter-spacing:.05em"><td style="padding:6px 0">Step</td><td align="right">${dayWord === "today" ? "Today" : "Yesterday"}</td><td align="right" style="padding-left:14px">7 days</td><td align="right" width="40%"></td></tr>`;
  const max = Math.max(1, rows.length);
  STEPS.forEach((name, k) => {
    const w = count(rows, k);
    h += `<tr style="border-top:1px solid #e8e8ed"><td style="padding:6px 0">${name}</td><td align="right">${count(t, k)}</td><td align="right" style="padding-left:14px">${w}</td><td align="right"><div style="background:#f5f5f7;border-radius:999px;height:8px;margin-left:10px"><div style="background:${AZ_COLORS[k % AZ_COLORS.length]};border-radius:999px;height:8px;width:${Math.max(2, Math.round(w / max * 100))}%"></div></div></td></tr>`;
  });
  // deno-lint-ignore no-explicit-any
  const forms = (l: any[]) => l.filter((r) => r.form_sent).length, booked = (l: any[]) => l.filter((r) => r.booked_visit).length;
  // deno-lint-ignore no-explicit-any
  const saw = (l: any[]) => l.filter((r) => (r.fz_step ?? 0) >= 6).length;
  void forms; void booked;
  h += `<tr style="border-top:1px solid #e8e8ed;font-weight:700"><td style="padding:6px 0">Saw their hot tubs</td><td align="right">${saw(t)}</td><td align="right" style="padding-left:14px">${saw(rows)}</td><td></td></tr></table>`;
  // Where the biggest drop is, in plain words.
  let worst = -1, drop = 0;
  for (let k = 1; k < STEPS.length; k++) { const d = count(rows, k - 1) - count(rows, k); if (d > drop) { drop = d; worst = k; } }
  if (worst > 0 && rows.length >= 10) h += `<p style="margin:8px 0 0;font-size:15px">The most people stop between <b>${STEPS[worst - 1]}</b> and <b>${STEPS[worst]}</b> (${drop} this week). That's the part to tighten next.</p>`;
  h += fzAnswersHtml(all);
  return lph + h;
}

// Find your Zen at the end of the presentation (Dec 5, 2026, Shaun: "keep data on these answers"):
// how far people got in the form and what they chose, saved as they tap, even if they never send it.
const FZ_Q: [string, string, Record<string, string>][] = [
  ["people", "How many people at once", { "1-2": "Just me, or the two of us", "3-4": "Three or four", "5+": "Five or more" }],
  ["size", "Size they want", { small: "Small", medium: "Medium", large: "Large", unsure: "Not sure yet" }],
  ["seat", "Lounger or no lounger", { lounger: "A lounger", seats: "No lounger, all seats", unsure: "Help me decide" }],
  ["spot", "A spot picked out", { yes: "Yes, knows exactly where", ideas: "A couple of ideas", no: "Not yet" }],
  ["longing", "How long they've wanted one", { new: "Just started thinking", months: "A few months", year: "About a year", years: "Years, it's time" }],
];
// deno-lint-ignore no-explicit-any
function fzAnswersHtml(rows: any[]): string {
  // deno-lint-ignore no-explicit-any
  const opened = rows.filter((r: any) => (r.fz_step ?? 0) >= 1);
  if (!opened.length) return `<p style="margin:14px 0 0;font-size:15px;color:#6e6e73">Nobody has started the five questions this week yet.</p>`;
  const screens = ["Started the questions", "Answered how many people", "Answered the size", "Answered lounger", "Answered the spot", "Answered how long and saw their hot tubs"];
  let h = `<p style="margin:18px 0 6px;font-weight:700;font-size:15px">The five questions, presentation and /zen/ (7 days)</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;border-collapse:collapse">`;
  // deno-lint-ignore no-explicit-any
  screens.forEach((name, i) => { h += `<tr style="border-top:1px solid #e8e8ed"><td style="padding:6px 0">${name}</td><td align="right">${rows.filter((r: any) => (r.fz_step ?? 0) >= i + 1).length}</td></tr>`; });
  // deno-lint-ignore no-explicit-any
  h += `</table>`;
  for (const [k, q, labels] of FZ_Q) {
    const tally: Record<string, number> = {};
    // deno-lint-ignore no-explicit-any
    for (const r of rows) { const v = r.fz_answers?.[k]; if (v) tally[v] = (tally[v] ?? 0) + 1; }
    const parts = Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([v, n]) => `${labels[v] ?? v}: <b>${n}</b>`);
    if (parts.length) h += `<p style="margin:8px 0 0;font-size:15px"><span style="color:#6e6e73">${q}.</span> ${parts.join(" &middot; ")}</p>`;
  }
  return h;
}

// Evening (7:30 pm): today so far. Morning (7:30 am, Shaun Dec 5, 2026, "we're losing 7:30 to midnight"): all of yesterday.
async function buildAdReport(morning = false): Promise<{ subject: string; html: string; preheader: string } | null> {
  const W = morning ? "yesterday" : "today", Wc = morning ? "Yesterday" : "Today";
  const day = await adStats(W, true);
  if (day.configured === false) return null;
  if (day.error) throw new Error(day.error);
  const week = await adStats("7d", true).catch(() => null);
  const db = admin();
  const since = morning ? sinceFor("yesterday").toISOString() : new Date(Date.now() - 24 * 3600e3).toISOString();
  const until = morning ? sinceFor("today").toISOString() : new Date(Date.now() + 60e3).toISOString();
  const dayIso = new Date(new Date(since).getTime() + 12 * 3600e3).toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
  // Noah: Messenger, Instagram and website chats in the window.
  const { data: chats } = await db.from("chat_threads").select("id, channel, name, created_at, last_user_at, handed_off_at").gte("last_user_at", since).lt("last_user_at", until).limit(200);
  // deno-lint-ignore no-explicit-any
  const newChats = (chats ?? []).filter((c: any) => c.created_at >= since).length;
  // deno-lint-ignore no-explicit-any
  const handed = (chats ?? []).filter((c: any) => c.handed_off_at && c.handed_off_at >= since && c.handed_off_at < until);

  const t = day.totals, o = day.ours, f = day.fund;
  const overall = overallRate(t, o.leads, o.sales);
  // deno-lint-ignore no-explicit-any
  const live = (day.campaigns ?? []).filter((c: any) => c.status === "ACTIVE");
  // deno-lint-ignore no-explicit-any
  const ads = live.flatMap((c: any) => (c.ads ?? []).filter((a: any) => a.status === "ACTIVE").map((a: any) => ({ ...a, campaign: c.name })));

  // Advice from the last 7 days (one day is too little to judge), saved so Apply works in Ad results.
  // deno-lint-ignore no-explicit-any
  let advice: any = null;
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (key && week && !week.error && ads.length) advice = await adviceFor(key, week).catch(() => null);

  const stripe = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${AZ_COLORS.map((c) => `<td height="6" style="background:${c};font-size:0;line-height:0">&nbsp;</td>`).join("")}</tr></table>`;
  const dateStr = new Date(new Date(since).getTime() + 12 * 3600e3).toLocaleDateString("en-CA", { timeZone: "America/Vancouver", weekday: "long", month: "long", day: "numeric" });
  const section = (title: string) => `<p style="font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#ca3432;margin:28px 0 8px">${title}</p>`;

  let html = stripe + `<p style="font-size:13px;color:#6e6e73;margin:18px 0 2px">${escapeHtml(dateStr)}</p>
<p style="font-size:26px;font-weight:700;letter-spacing:-0.02em;margin:0 0 14px">${morning ? "Yesterday, the whole day" : "Your ads today"}</p>
<div style="border:1px solid #e8e8ed;border-radius:16px;padding:16px 18px">
  <div>${pill(overall.word, overall.tone, overall.n)}</div>
  <p style="margin:10px 0 0;font-size:16px">${escapeHtml(ads.length ? overall.say : "No ads are running right now.")}</p>
</div>`;

  html += `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px"><tr>
${tileCell(`Spent ${W}`, cad(t.spend, true), week && !week.error ? `${cad(week.totals.spend, true)} this week` : "")}
${tileCell("People who saw them", t.reach.toLocaleString("en-CA"), `${t.clicks.toLocaleString("en-CA")} tapped through`)}
${tileCell("Each tap cost", t.clicks ? cad(t.spend / t.clicks, true) : "-", "Lower is better")}
</tr><tr>
${tileCell("New leads", String(o.leads), o.leads ? `${cad(t.spend / o.leads, true)} each` : "Find your Zen forms")}
${tileCell("Chats with Noah", String((chats ?? []).length), newChats ? `${newChats} new ${W}` : "Messenger and Instagram")}
${tileCell("Ad budget left", cad(f.left), `${cad(f.spent, true)} spent so far`)}
</tr></table>`;

  html += await salesSection(section, morning).catch((e) => { console.error("salesSection", e); return ""; });

  // What to do
  html += section("What to do");
  if (advice && advice.recommendations?.length) {
    html += `<p style="margin:0 0 10px">${escapeHtml(advice.summary)}</p>`;
    const label: Record<string, string> = { budget: "Change the budget", pause: "Pause", resume: "Turn on", copy: "Try new wording" };
    // deno-lint-ignore no-explicit-any
    html += advice.recommendations.map((r: any, i: number) => `<div style="background:#f5f5f7;border-radius:12px;padding:12px 14px;margin:0 0 8px">
  <div style="font-size:12px;font-weight:700;color:#347c6e;text-transform:uppercase;letter-spacing:.06em">${i + 1}. ${label[r.type] ?? r.type}</div>
  <div style="font-weight:600;margin:2px 0 4px">${escapeHtml(r.target_name)}${r.type === "budget" ? ` &rarr; ${cad(r.new_budget)} a day` : ""}</div>
  <div style="font-size:15px">${escapeHtml(r.why)}</div>${r.type === "copy" ? `<div style="font-size:14px;color:#6e6e73;margin-top:6px">New headline: <b style="color:#1d1d1f">${escapeHtml(r.new_headline)}</b></div>` : ""}</div>`).join("");
    html += `<p style="margin:16px 0"><a href="${SITE_URL}/staff/#adresults" style="background:#ca3432;color:#ffffff;text-decoration:none;font-weight:600;padding:13px 24px;border-radius:999px;display:inline-block">Review and apply in Ad results</a></p>
<p style="font-size:13px;color:#6e6e73;margin:0">Nothing changes until you tap Apply. These look at the last 7 days, because one day is too little to judge.</p>`;
  } else if (advice) {
    html += `<p style="margin:0">${escapeHtml(advice.summary || "No changes needed right now.")}</p><p style="margin:8px 0 0"><b>No changes needed right now.</b></p>`;
  } else {
    html += `<p style="margin:0">${ads.length ? "Nothing to change yet. Let the ads run." : "Turn an ad on in Ad results, or make one in Ad studio."}</p>`;
  }

  // Each running ad
  if (ads.length) {
    html += section("Each ad");
    // deno-lint-ignore no-explicit-any
    html += ads.map((a: any) => {
      const r = rateAd(a);
      return `<div style="border:1px solid #e8e8ed;border-radius:12px;padding:12px 14px;margin:0 0 8px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-weight:600">${escapeHtml(a.headline || a.name)}${/Messenger/.test(a.campaign) ? ' <span style="color:#6e6e73;font-weight:400">(Messenger)</span>' : ""}</td><td align="right">${pill(r.word, r.tone, r.n)}</td></tr></table>
  <div style="font-size:14px;color:#6e6e73;margin-top:6px">${cad(a.spend, true)} spent &middot; ${a.reach.toLocaleString("en-CA")} people saw it &middot; ${a.clicks} taps${a.clicks ? ` at ${cad(a.spend / a.clicks, true)} each` : ""}</div>
  <div style="font-size:15px;margin-top:4px">${escapeHtml(r.say)}</div></div>`;
    }).join("");
  }

  // Facebook vs Instagram (this week)
  // deno-lint-ignore no-explicit-any
  const plats = (week && !week.error ? week.platforms : day.platforms ?? []).filter((p: any) => p.spend > 0).sort((a: any, b: any) => b.spend - a.spend);
  if (plats.length) {
    html += section("Facebook or Instagram (this week)");
    // deno-lint-ignore no-explicit-any
    const max = Math.max(...plats.map((p: any) => p.spend)) || 1;
    // deno-lint-ignore no-explicit-any
    html += plats.map((p: any, i: number) => `<div style="margin:0 0 10px"><div style="font-weight:600">${PLATFORM_NAME[p.platform] ?? p.platform} <span style="color:#6e6e73;font-weight:400">${cad(p.spend, true)} &middot; ${p.clicks} taps${p.clicks ? ` at ${cad(p.spend / p.clicks, true)}` : ""}</span></div>
  <div style="background:#f5f5f7;border-radius:999px;height:10px;margin-top:4px"><div style="background:${AZ_COLORS[[0, 4, 2, 5][i % 4]]};border-radius:999px;height:10px;width:${Math.max(3, Math.round(p.spend / max * 100))}%"></div></div></div>`).join("");
  }

  html += await funnelSection(section, dayIso, W);
  html += await visitsSection(section, dayIso, W);

  // People
  if (o.list.length || handed.length) {
    html += section("People to follow up with");
    // deno-lint-ignore no-explicit-any
    const leadsToday = o.list.filter((l: any) => l.when >= since && l.when < until);
    // deno-lint-ignore no-explicit-any
    html += leadsToday.map((l: any) => `<p style="margin:0 0 6px">&#9679; <b>${escapeHtml(l.name || "Someone")}</b> filled out Find your Zen${l.bought ? " and bought" : ""}.</p>`).join("");
    // deno-lint-ignore no-explicit-any
    html += handed.map((c: any) => `<p style="margin:0 0 6px">&#9679; <b>${escapeHtml(c.name || "Someone")}</b> was handed to you by Noah on ${c.channel === "web" ? "the website" : CH_NAME[c.channel] || "Messenger"}.</p>`).join("");
    if (!leadsToday.length && !handed.length) html += `<p style="margin:0;color:#6e6e73">No one new ${W}.</p>`;
    html += `<p style="margin:12px 0 0"><a href="${SITE_URL}/staff/#customers" style="color:#ca3432;font-weight:600">Open Customers</a></p>`;
  }

  html += `<p style="font-size:13px;color:#6e6e73;margin:28px 0 0">${morning ? `"Yesterday" means the whole day, midnight to midnight.` : `"Today" means since midnight. Tomorrow at 7:30 am you get the whole day.`} Ratings are our own rule of thumb: how often people tap, what a tap costs, leads, and whether people have seen an ad too often. Leads and sales count most.</p>`;

  const subject = `${morning ? "Yesterday's ads, the whole day" : "Your ads today"}: ${overall.word}, ${cad(t.spend, true)} spent, ${o.leads} lead${o.leads === 1 ? "" : "s"}`;
  return { subject, html, preheader: `${cad(t.spend, true)} spent, ${t.clicks} taps, ${o.leads} leads, ${(chats ?? []).length} chats with Noah.` };
}

// ---- Delivery crews and customer ratings (Dec 9, 2026, Shaun) ----
// A crew is a delivery-role login. The sales team assigns a crew to a sale and can change it; ten minutes after the
// crew marks it delivered, the customer gets a thank-you and rates professionalism, attitude and competency (1 to 5)
// with notes. The crew sees their ratings, and the notes only when an admin shares them. Shaun and Tovi get every rating.
const RATE_KEYS = ["professionalism", "attitude", "competency"] as const;
const RATE_LABEL: Record<string, string> = { professionalism: "Professionalism", attitude: "Attitude", competency: "Competency" };
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);
// deno-lint-ignore no-explicit-any
const avgOf = (r: any) => { const v = RATE_KEYS.map((k) => Number(r[k])).filter((x) => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
async function teamName(id: string | null): Promise<string> {
  if (!id) return "";
  const { data } = await admin().from("profiles").select("company_name, full_name, email").eq("id", id).maybeSingle();
  return data?.company_name || data?.full_name || data?.email || "";
}

// ---- Delivery crew emails (Shaun, Dec 9, 2026) ----
// When a crew is assigned, Noah sends them the job: who sold it, the hot tub with its size and weight,
// what comes with it, the time frame and the address. No customer details until a day is booked.
// deno-lint-ignore no-explicit-any
async function salespeopleNames(ids: any[]): Promise<Record<string, string>> {
  const u = [...new Set(ids.filter(Boolean).map(String))];
  if (!u.length) return {};
  const { data } = await admin().from("profiles").select("id, full_name, email").in("id", u);
  return Object.fromEntries((data ?? []).map((p) => [p.id, p.full_name || p.email]));
}
async function addonNames(): Promise<Record<string, { name: string; kind: string }>> {
  const { data } = await admin().from("addons").select("id, name, kind");
  return Object.fromEntries((data ?? []).map((a) => [a.id, { name: a.name, kind: a.kind }]));
}
const isNo = (v: unknown) => !String(v ?? "").trim() || /^(no|none|n\/?a|-|not included)$/i.test(String(v).trim());
// deno-lint-ignore no-explicit-any
function jobFor(s: any, names: Record<string, string>, addons: Record<string, { name: string; kind: string }>) {
  const spec = TUB_SPECS[String(s.tub_model ?? "").toLowerCase().trim()];
  const kinds = new Set<string>(), acc: string[] = [];
  for (const x of s.extras ?? []) {
    const a = addons[x.id], kind = a?.kind ?? "";
    if (kind === "delivery" || /^delivery$/i.test(String(x.name))) continue;
    kinds.add(kind);
    acc.push(a?.name || x.name);
  }
  if (!kinds.has("cover_lifter") && !isNo(s.lifter)) acc.push(/lift/i.test(s.lifter) ? s.lifter : `Cover lifter (${s.lifter})`);
  if (!kinds.has("steps") && !isNo(s.steps)) acc.push(/step/i.test(s.steps) ? s.steps : `Steps (${s.steps})`);
  if (!isNo(s.spa_cover)) acc.push(`Cover: ${s.spa_cover}`);
  const timeframe = [String(s.est_delivery ?? "").trim(), s.delivery_window ? `Customer asked for ${windowLabel(s.delivery_window)}` : ""].filter(Boolean).join(". ");
  return {
    salesperson: names[s.salesperson_id] || s.rep_name || "AquaZen",
    tub: [s.tub_make, s.tub_model].filter(Boolean).join(" ") || productNoun(s),
    shell: s.shell_colour || "", cabinet: s.siding || "",
    size: spec?.size || "", size_mm: spec?.mm || "", dry: spec?.dry || "", full: spec?.full || "", gal: spec?.gal || "", power: spec?.power || "",
    accessories: acc, upgrades: s.other || "", timeframe,
  };
}
const dayLong = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-CA", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });

async function crewEmail(saleId: string, kind: "new" | "moved" | "booked" | "changed" | "unbooked" | "access" | "tomorrow", teamId: string) {
  try {
    const db = admin();
    const { data: s } = await db.from("sales").select("*, customers(name, cell, address, city_pc, access_notes, access_wiring, access_crane, access_photo_paths, access_photo_notes, access_customer_notes, ready, access_sent_at)").eq("id", saleId).maybeSingle();
    const { data: t } = await db.from("profiles").select("full_name, email").eq("id", teamId).maybeSingle();
    if (!s || !t?.email) return;
    const job = jobFor(s, await salespeopleNames([s.salesperson_id]), await addonNames());
    const c = s.customers ?? {}, addr = [c.address, c.city_pc].filter(Boolean).join(", ");
    const first = firstNameOf(t.full_name || "") || "there";
    const day = s.delivery_date ? dayLong(s.delivery_date) : "";
    const row = (k: string, v: string) => v ? `<tr><td style="padding:6px 12px 6px 0;color:${MUTED};vertical-align:top;white-space:nowrap">${k}</td><td style="padding:6px 0"><b>${escapeHtml(v)}</b></td></tr>` : "";
    const table = `<table style="border-collapse:collapse;font-size:15px;margin:8px 0 16px">
${row("Sold by", job.salesperson)}${row("Hot tub", job.tub)}${row("Shell", job.shell)}${row("Cabinet", job.cabinet)}
${row("Size", [job.size, job.size_mm && `(${job.size_mm})`].filter(Boolean).join(" "))}${row("Weight dry", job.dry)}${row("Weight full", job.full)}${row("Water", job.gal && `${job.gal} US gallons`)}
${row("Comes with", job.accessories.join(", ") || "Nothing extra")}
${row(day ? "Delivery day" : "Time frame", day || job.timeframe || "To be confirmed")}
${row("Deliver to", addr || "Address to come")}
${row("Electrical", c.access_wiring ? WIRING[c.access_wiring] ?? "" : "")}${row("Crane", c.access_crane ? "Yes, a crane is needed" : "")}</table>`;
    // Access notes and photos from the in-home consultation (signed links last a week; the portal always has them).
    const shots = await accessItems(c.access_photo_paths ?? [], 7 * 86400);
    const access = (c.access_notes || c.access_customer_notes || shots.length) ? `${h("Access")}${c.access_notes ? `<p style="white-space:pre-line">${escapeHtml(c.access_notes)}</p>` : ""}${c.access_customer_notes ? `<p style="white-space:pre-line"><b>From the customer:</b> ${escapeHtml(c.access_customer_notes)}</p>` : ""}${shots.length ? `<p>${shots.map((p) => `<a href="${p.url}" style="display:inline-block;margin:0 6px 6px 0;text-decoration:none;color:#1d1d1f;font-size:12px;vertical-align:top"><img src="${p.url}" width="160" style="display:block;width:160px;height:120px;object-fit:cover;border-radius:8px" alt="${escapeHtml(ACCESS_SLOTS[p.slot] ?? "Access photo")}">${escapeHtml(ACCESS_SLOTS[p.slot] ?? "")}</a>`).join("")}</p>` : ""}` : "";
    const who = c.name ? `${h("The customer")}<p><b>${escapeHtml(c.name)}</b>${c.cell ? ` &nbsp; <a href="tel:${escapeHtml(String(c.cell).replace(/[^\d+]/g, ""))}">${escapeHtml(c.cell)}</a>` : ""}</p><p>${day ? "The sales team confirms the delivery time with them by phone the day before." : "The sales team books the day with them and lets you know."}</p>` : "";
    const link = (kind === "new" || kind === "booked" || kind === "changed")
      ? `<p><b>Please tap Accept${day ? ` (confirming ${escapeHtml(day)})` : ""} in your portal</b>, so we know you've got it.</p>${button("Open it and accept", `${SITE_URL}/staff/#deliveries`)}`
      : button("Open it in your portal", `${SITE_URL}/staff/#deliveries`);
    let subject = "", pre = "", body = "";
    if (kind === "new") {
      subject = "AquaZen has a delivery for you";
      pre = `${job.tub}${c.city_pc ? ` to ${c.city_pc}` : ""}`;
      body = `<p>Hi ${escapeHtml(first)},</p><p>Good news: ${escapeHtml(job.salesperson)} just sold ${/^[aeiou]/i.test(job.tub) ? "an" : "a"} ${escapeHtml(job.tub)}, and it's yours to deliver. Here's the job.</p>${table}${access}${who}${link}`;
    } else if (kind === "booked" || kind === "changed") {
      subject = kind === "booked" ? `Delivery booked: ${day}` : `Delivery moved to ${day}`;
      pre = `${job.tub} on ${day}`;
      body = `<p>Hi ${escapeHtml(first)},</p><p>The ${escapeHtml(job.tub)} ${kind === "booked" ? "is booked for" : "has moved to"} <b>${escapeHtml(day)}</b>.</p>${table}${access}${who}${link}`;
    } else if (kind === "tomorrow") {
      subject = `Tomorrow: ${job.tub} delivery${c.city_pc ? ` in ${c.city_pc}` : ""}`;
      pre = `${day}. Everything you need.`;
      body = `<p>Hi ${escapeHtml(first)},</p><p>A reminder that the ${escapeHtml(job.tub)} goes out tomorrow, <b>${escapeHtml(day)}</b>.${s.crew_accepted_at ? "" : " <b>You haven't accepted this one yet</b>: please tap Accept in your portal."}</p>${table}${access}${who}${button("Open it in your portal", `${SITE_URL}/staff/#deliveries`)}`;
    } else if (kind === "access") {
      subject = `Access notes updated: ${job.tub}`;
      pre = "What to expect when you get there.";
      body = `<p>Hi ${escapeHtml(first)},</p><p>We've updated what to expect at the ${escapeHtml(job.tub)} delivery${c.city_pc ? ` in ${escapeHtml(c.city_pc)}` : ""}.</p>${table}${access}${who}${link}`;
    } else if (kind === "unbooked") {
      subject = `Delivery day taken off: ${job.tub}`;
      pre = "The day is off for now. We'll send the new one.";
      body = `<p>Hi ${escapeHtml(first)},</p><p>The delivery day for the ${escapeHtml(job.tub)}${addr ? ` going to ${escapeHtml(c.city_pc || addr)}` : ""} has been taken off for now. It stays on your list, and we'll send the new day as soon as it's booked.</p>${link}`;
    } else {
      subject = `Delivery moved to another crew: ${job.tub}`;
      pre = "No need to deliver this one.";
      body = `<p>Hi ${escapeHtml(first)},</p><p>The ${escapeHtml(job.tub)}${addr ? ` going to ${escapeHtml(c.city_pc || addr)}` : ""} has moved to another crew, so there's nothing for you to do on this one. Thanks for being ready.</p>`;
    }
    await sendEmail({
      from: NOAH_FROM, to: t.email, reply_to: REPLY_TO, subject,
      html: emailShell({ preheader: pre, body: body + `<p>Noah<br><span style="color:${MUTED}">AquaZen's Internet Manager. Noah is an AI; reply and it goes to Shaun.</span></p>` }),
    });
    await logEvent(saleId, `crew_${kind}`, null, { to: t.email });
  } catch (e) { console.error("crew email", e); }
}

// ---- Access for the delivery crew (Dec 10, 2026, Shaun) ----
// From the in-home consultation: notes, labelled photos, wiring and crane, so the crew knows what they're walking into.
// The photos we need before delivery (Dec 10, 2026, Shaun). The customer takes them in their account after buying,
// or the sales team takes them at the in-home consultation. We don't carry hot tubs up or down staircases.
const ACCESS_SLOTS: Record<string, string> = { parking: "Where the truck and trailer park, to the gate", gate: "Gate access", corners: "Tight corners", obstacles: "Anything in the way", spot: "Where it's going", steps: "Steps on the way", panel: "Electrical panel", gfci: "GFCI disconnect", extra: "More" };
const ACCESS_NEEDED = ["parking", "gate", "spot", "panel"];
const WIRING: Record<string, string> = { done: "Electrical is done", required: "Electrical required" };
const accessSlotOf = (path: string) => { const m = /access-\d+-([a-z]+?)(?:-\d+)?\.(?:jpg|png)$/.exec(path); return m && ACCESS_SLOTS[m[1]] ? m[1] : "extra"; };
const accessItems = async (paths: string[], secs = 3600) => {
  if (!paths?.length) return [];
  const { data } = await admin().storage.from("agreements").createSignedUrls(paths, secs);
  return paths.map((p, i) => ({ path: p, url: data?.[i]?.signedUrl ?? "", slot: accessSlotOf(p) })).filter((x) => x.url);
};
// deno-lint-ignore no-explicit-any
const accessOf = async (s: any) => ({ notes: s.access_notes ?? "", wiring: s.access_wiring ?? "", crane: !!s.access_crane, photos: (await accessItems(s.access_photo_paths ?? [])).map((p) => ({ ...p, talk: (s.access_photo_notes ?? {})[p.path] ?? [] })), customer_notes: s.access_customer_notes ?? "", ready: s.ready ?? {}, sent_at: s.access_sent_at ?? null });
// Upload / replace / remove access photos for a customer. Returns the new path list, or an error message.
// deno-lint-ignore no-explicit-any
async function saveAccessPhotos(c: any, b: any): Promise<{ paths?: string[]; changed: boolean; error?: string; code?: number }> {
  const db = admin();
  const photos = readPhotos(b.photos, 8);
  if (typeof photos === "string") return { error: photos, code: 400, changed: false };
  let paths: string[] = [...(c.access_photo_paths ?? [])];
  const slot = ACCESS_SLOTS[String(b.slot ?? "")] ? String(b.slot) : "extra";
  if (photos.length && slot !== "extra") {
    const old = paths.filter((p) => accessSlotOf(p) === slot);
    if (old.length) { await db.storage.from("agreements").remove(old); paths = paths.filter((p) => !old.includes(p)); }
  }
  if (Array.isArray(b.remove)) {
    const want = (b.remove as unknown[]).map(String), rm = paths.filter((p) => want.includes(p));
    if (rm.length) { await db.storage.from("agreements").remove(rm); paths = paths.filter((p) => !rm.includes(p)); }
  }
  if (paths.length + photos.length > 24) return { error: "That's plenty of access photos (24 at most).", code: 400, changed: false };
  const stamp = Date.now();
  for (let i = 0; i < photos.length; i++) {
    const path = `cust-${c.id}/access-${stamp}-${slot}-${i + 1}.${photos[i].type === "image/png" ? "png" : "jpg"}`;
    const up = await db.storage.from("agreements").upload(path, photos[i].bytes, { contentType: photos[i].type, upsert: true });
    if (up.error) return { error: "A photo didn't upload. Please try again.", code: 500, changed: false };
    paths.push(path);
  }
  return { paths, changed: photos.length > 0 || Array.isArray(b.remove) };
}

// POST {sale_id | customer_id, notes?, wiring?, crane?, photos?: [dataUrl], slot?, remove?: [path], notify?: boolean}
// Access lives on the customer (Dec 10, 2026, Shaun): it can be filled in at the in-home consultation before
// there's a sale, and every sale of theirs reads it. With only an id it reads. Staff on their own customers and
// sales, admins on all, the crew (read only) on tubs assigned to them.
async function route_access_record(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  // deno-lint-ignore no-explicit-any
  let sale: any = null, custId = String(b.customer_id ?? "");
  if (b.sale_id) {
    const { data } = await db.from("sales").select("id, salesperson_id, status, delivery_team_id, customer_id").eq("id", String(b.sale_id)).maybeSingle();
    if (!data) return jsonAuth(req, { error: "Sale not found." }, 404);
    if (!canDeliver(me, data)) return jsonAuth(req, { error: "This isn't your sale." }, 403);
    if (me.profile.role === "delivery" && data.delivery_team_id && data.delivery_team_id !== me.user.id) return jsonAuth(req, { error: "This delivery is assigned to another crew." }, 403);
    sale = data; custId = data.customer_id;
  }
  const { data: cust } = await db.from("customers").select("id, created_by, " + "address, city_pc, saved, cart, plan_tubs, delivery_team_id, crew_plan, crew_plan_at, access_notes, access_wiring, access_crane, access_photo_paths, access_photo_notes, access_customer_notes, ready, access_sent_at").eq("id", custId).maybeSingle();
  if (!cust) return jsonAuth(req, { error: "Customer not found." }, 404);
  // deno-lint-ignore no-explicit-any
  const c: any = cust;
  const writing = b.notes !== undefined || b.wiring !== undefined || b.crane !== undefined || b.photos || b.remove || b.notify;
  if (writing && me.profile.role === "delivery") return jsonAuth(req, { error: "The sales team keeps the access notes." }, 403);
  if (!sale && me.profile.role !== "admin") {
    if (me.profile.role !== "staff") return jsonAuth(req, { error: "This isn't your customer." }, 403);
    if (c.created_by !== me.user.id) {
      const { count } = await db.from("sales").select("id", { count: "exact", head: true }).eq("customer_id", c.id).eq("salesperson_id", me.user.id);
      if (!count) return jsonAuth(req, { error: "This isn't your customer." }, 403);
    }
  }
  const patch: Record<string, unknown> = {};
  if (b.notes !== undefined) patch.access_notes = String(b.notes ?? "").trim().slice(0, 3000) || null;
  if (b.wiring !== undefined) patch.access_wiring = WIRING[String(b.wiring)] ? String(b.wiring) : null;
  if (b.crane !== undefined) patch.access_crane = b.crane === true;
  const saved = await saveAccessPhotos(c, b);
  if (saved.error) return jsonAuth(req, { error: saved.error }, saved.code ?? 400);
  if (saved.changed) patch.access_photo_paths = saved.paths;
  if (Object.keys(patch).length) {
    const { error } = await db.from("customers").update(patch).eq("id", c.id);
    if (error) return jsonAuth(req, { error: "Couldn't save the access notes." }, 500);
  }
  // "Save and email the crew": every open delivery of theirs that has a crew (or just this sale's).
  let emailed = 0;
  if (b.notify === true) {
    let q = db.from("sales").select("id, delivery_team_id").eq("customer_id", c.id).not("delivery_team_id", "is", null).not("status", "in", "(draft,cancelled,delivered)");
    if (sale) q = q.eq("id", sale.id);
    for (const x of (await q).data ?? []) { await crewEmail(x.id, "access", x.delivery_team_id); emailed++; }
    // The crew planning it before they buy (Dec 15, 2026).
    if (!sale && c.delivery_team_id && !emailed && !(await sold(db, c.id))) { await planEmail({ ...c, ...patch }, "access", c.delivery_team_id); emailed++; }
  }
  // Does any open sale of theirs have a crew? (so the page can offer "Save and email the crew")
  const { count: crewed } = await db.from("sales").select("id", { count: "exact", head: true }).eq("customer_id", c.id).not("delivery_team_id", "is", null).not("status", "in", "(draft,cancelled,delivered)");
  return jsonAuth(req, { ok: true, emailed: emailed > 0, crewed: (crewed ?? 0) > 0 || (!sale && !!c.delivery_team_id), access: await accessOf({ ...c, ...patch }),
    plan: sale ? null : { team_id: c.delivery_team_id ?? null, crew: await teamName(c.delivery_team_id ?? null), text: c.crew_plan ?? "", at: c.crew_plan_at ?? null, tubs: c.plan_tubs ?? [], guess: (c.plan_tubs ?? []).length ? [] : planTubs(c).map((n) => n.toLowerCase()), specs: planSpecs(c) } });
}

// ---- Vancouver time helpers ----
const TZ = "America/Vancouver";
const vanDate = (addDays = 0) => new Date(Date.now() + addDays * 864e5).toLocaleDateString("en-CA", { timeZone: TZ });
const vanHour = () => Number(new Date().toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hour12: false })) % 24;
function vanToUtc(d: string, t: string): string {
  const guess = new Date(`${d}T${t}:00Z`);
  const wall = new Date(guess.toLocaleString("en-US", { timeZone: TZ }));
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() + (utc.getTime() - wall.getTime())).toISOString();
}
const vanLabel = (iso: string) => `${new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" })} at ${vanTime(iso)}`;
const vanTime = (iso: string) => new Date(iso).toLocaleTimeString("en-CA", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

// Leads and service requests must always reach someone: Shaun when nobody has them turned on.
async function orShaun(p: Promise<string[]>) { const to = await p; return to.length ? to : ["shaun@aquazen.ca"]; }
const leadsTo = () => orShaun(staffEmails("leads"));
// The salesperson and admins who chose this kind of email on the Team page (Dec 10, 2026).
const teamTo = (salespersonId?: string | null, kind = "delivery") => staffEmails(kind, salespersonId);

// ---- In-home consultation (Dec 10, 2026, Shaun) ----
const CONSULT_WHAT = `<ul style="padding-left:20px;margin:8px 0 16px">
<li style="margin-bottom:6px"><b>Find the hot tub that fits exactly how you want to use it</b>, which means every seat is one you'll love.</li>
<li style="margin-bottom:6px"><b>Plan how we'll get it there</b>: the path from the street, gates and steps, which means delivery day goes smoothly.</li>
<li><b>Make sure you're ready for delivery day</b>: the spot, the base and the electrical, which means no surprises.</li></ul>`;
const CONSULT_READY = `<p>It helps to have an idea of where you picture it, a way into the backyard, and access to your electrical panel so we can look at it together.</p>`;

// POST {customer_id, date: YYYY-MM-DD, time: HH:MM, email_customer?: boolean} or {customer_id, cancel: true}
async function route_visit_book(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || !["admin", "staff"].includes(me.profile.role)) return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: c } = await db.from("customers").select("*").eq("id", String(b.customer_id ?? "")).maybeSingle();
  if (!c) return jsonAuth(req, { error: "Customer not found." }, 404);
  if (me.profile.role !== "admin" && c.created_by !== me.user.id) return jsonAuth(req, { error: "This isn't your customer." }, 403);
  if (b.cancel === true) {
    await db.from("customers").update({ visit_at: null, visit_booked_at: null, visit_reminded_for: null, updated_at: new Date().toISOString() }).eq("id", c.id);
    return jsonAuth(req, { ok: true, visit_at: null, visit_booked_at: null });
  }
  const d = String(b.date ?? ""), t = String(b.time ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}$/.test(t)) return jsonAuth(req, { error: "Choose the day and the time." }, 400);
  const at = vanToUtc(d, t);
  if (new Date(at).getTime() < Date.now() - 36e5) return jsonAuth(req, { error: "That time has already passed." }, 400);
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { visit_at: at, visit_booked_at: c.visit_booked_at ?? now, qualified_at: c.qualified_at ?? now, visit_reminded_for: null, updated_at: now };
  const { error } = await db.from("customers").update(patch).eq("id", c.id);
  if (error) return jsonAuth(req, { error: "Couldn't book the consultation." }, 500);
  let emailed = false;
  if (b.email_customer && c.email) {
    const who = firstNameOf(me.profile.full_name || "") || "Shaun", when = vanLabel(at);
    try {
      await sendEmail({
        from: FROM, to: c.email, reply_to: me.profile.email || REPLY_TO, subject: `Your Zen starts at home: ${when}`,
        html: emailShell({ preheader: `Your in-home consultation is booked for ${when}.`, body:
          `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p><p>You're booked for your in-home consultation on <b>${escapeHtml(when)}</b>${c.address ? ` at ${escapeHtml([c.address, c.city_pc].filter(Boolean).join(", "))}` : ""}. I'll come to you.</p>
${h("What we'll do together")}${CONSULT_WHAT}${CONSULT_READY}
<p style="color:${MUTED}">Need a different time? Call or text 236-304-4424, or just reply to this email.</p><p>${escapeHtml(who)}</p>` }),
      });
      emailed = true;
    } catch (e) { console.error("consult email", e); }
  }
  return jsonAuth(req, { ok: true, emailed, ...patch });
}

// POST {sale_id}  The crew accepts the job (and, once it's booked, the day). An unassigned job becomes theirs.
async function route_delivery_accept(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me || me.profile.role !== "delivery") return jsonAuth(req, { error: "Only a delivery crew can accept a delivery." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: sale } = await db.from("sales").select("*, customers(name, city_pc)").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!sale) return jsonAuth(req, { error: "Sale not found." }, 404);
  if (sale.delivery_team_id && sale.delivery_team_id !== me.user.id) return jsonAuth(req, { error: "This delivery is assigned to another crew." }, 403);
  if (["draft", "awaiting_customer", "cancelled", "delivered"].includes(sale.status)) return jsonAuth(req, { error: "There's nothing to accept on this one." }, 409);
  const at = new Date().toISOString();
  await db.from("sales").update({ delivery_team_id: me.user.id, crew_accepted_at: at }).eq("id", sale.id);
  await db.from("delivery_reviews").update({ team_id: me.user.id }).eq("sale_id", sale.id).is("submitted_at", null);
  await logEvent(sale.id, "crew_accepted", me.user.id, { day: sale.delivery_date ?? null });
  try {
    const crew = me.profile.full_name || me.profile.email, to = await teamTo(sale.salesperson_id);
    const what = `${productWhat(sale)}${sale.customers?.city_pc ? ` going to ${sale.customers.city_pc}` : ""}`;
    if (to.length) await sendEmail({
      from: NOAH_FROM, to, reply_to: NOAH_REPLY, subject: `${crew} accepted delivery #${sale.number}${sale.delivery_date ? ` for ${dayLong(sale.delivery_date)}` : ""}`,
      html: emailShell({ team: true, preheader: "The crew has the job.", body: `<p><b>${escapeHtml(crew)}</b> accepted the ${escapeHtml(what)} (agreement #${sale.number})${sale.delivery_date ? ` and confirmed <b>${escapeHtml(dayLong(sale.delivery_date))}</b>` : ""}.</p>${button(`${SITE_URL}/staff/#sale-${sale.id}`, "Open the sale")}` }),
    });
  } catch (e) { console.error("accept email", e); }
  return jsonAuth(req, { ok: true, crew_accepted_at: at, delivery_team_id: me.user.id });
}

// ---- Balance reminder email (shared by the pay-link button and the daily run) ----
// deno-lint-ignore no-explicit-any
async function sendBalanceEmail(sale: any, second = false) {
  const c = sale.customers, link = await payLinkFor(sale);
  const day = sale.delivery_date ? dayLong(sale.delivery_date) : "";
  await sendEmail({
    from: FROM, to: c.email, reply_to: REPLY_TO,
    subject: second ? `A friendly reminder: your balance, then your Zen is on its way (agreement #${sale.number})` : `Your balance, then your Zen is on its way (agreement #${sale.number})`,
    html: emailShell({ preheader: "Pay your balance securely online before delivery.", body:
      `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p><p>${second ? "Just a friendly reminder: your" : "Your"} ${escapeHtml(productWhat(sale))} is getting close${day ? `, with delivery booked for <b>${escapeHtml(day)}</b>` : ""}. Your remaining balance is <b>${money(sale.balance)}</b>. Paying it before delivery means delivery day is simple, with nothing to sort out at the door.</p>
<p>You can pay securely online by card, right from your phone or computer:</p>${button(link, "Pay my balance")}
<p style="color:${MUTED}">Questions? Call or text me at 236-304-4424.</p><p>Shaun</p>` }),
  });
}

// ---- Daily reminders (pg_cron hourly at :07; sends from 8 am Vancouver time, once per item per day) ----
// Day before a consultation: the customer. Day before a delivery: the customer and the crew.
// Balance: two weeks before delivery, then five days before if still owing. Every morning: one "Today and tomorrow"
// email to each salesperson and admin with what to confirm (Dec 10, 2026, Shaun).
async function route_daily_reminders(req: Request): Promise<Response> {
  const db = admin();
  const { data: ok } = await db.rpc("check_cron_secret", { s: req.headers.get("x-cron-secret") ?? "" });
  if (!ok) return new Response("Forbidden", { status: 403 });
  const force = new URL(req.url).searchParams.get("force") === "1";
  if (!force && vanHour() < 8) return new Response(JSON.stringify({ skipped: "before 8 am" }));
  const today = vanDate(0), tomorrow = vanDate(1), done: Record<string, number> = { consult: 0, crew: 0, customer: 0, balance: 0, digest: 0 };
  // deno-lint-ignore no-explicit-any
  const digest: Record<string, { lines: string[]; owing: string[]; cold: string[] }> = {};
  const add = (to: string[], line: string, owing: boolean | "cold" = false) => { for (const e of to) { (digest[e] ??= { lines: [], owing: [], cold: [] })[owing === "cold" ? "cold" : owing ? "owing" : "lines"].push(line); } };

  // Consultations tomorrow (and today, for the digest).
  const startT = vanToUtc(today, "00:00"), endTm = vanToUtc(vanDate(2), "00:00");
  const { data: visits } = await db.from("customers").select("id, name, email, cell, address, city_pc, created_by, visit_at, visit_reminded_for").gte("visit_at", startT).lt("visit_at", endTm);
  for (const c of visits ?? []) {
    const d = new Date(c.visit_at).toLocaleDateString("en-CA", { timeZone: TZ });
    add(await teamTo(c.created_by, "digest"), `<b>${d === today ? "Today" : "Tomorrow"} ${escapeHtml(vanTime(c.visit_at))}</b>: in-home consultation with ${escapeHtml(c.name)}${c.cell ? `, ${escapeHtml(c.cell)}` : ""}${c.city_pc ? `, ${escapeHtml(c.city_pc)}` : ""}`);
    if (d === tomorrow && c.email && c.visit_reminded_for !== tomorrow) {
      try {
        await sendEmail({
          from: FROM, to: c.email, reply_to: REPLY_TO, subject: `See you tomorrow at ${vanTime(c.visit_at)}`,
          html: emailShell({ preheader: "Your in-home consultation is tomorrow.", body: `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p><p>Just a reminder: your in-home consultation is tomorrow, <b>${escapeHtml(vanLabel(c.visit_at))}</b>. I'm looking forward to it.</p>${CONSULT_WHAT}${CONSULT_READY}<p style="color:${MUTED}">Need a different time? Call or text 236-304-4424.</p><p>Shaun</p>` }),
        });
        done.consult++;
      } catch (e) { console.error("consult reminder", e); }
      await db.from("customers").update({ visit_reminded_for: tomorrow }).eq("id", c.id);
    }
  }

  // Deliveries today and tomorrow.
  const { data: dels } = await db.from("sales").select("*, customers(name, email, cell, address, city_pc)").in("delivery_date", [today, tomorrow]).neq("status", "delivered").neq("status", "cancelled");
  for (const s of dels ?? []) {
    const c = s.customers ?? {}, crew = s.delivery_team_id ? await teamName(s.delivery_team_id) : "";
    const flags = [!crew ? "no crew assigned yet" : !s.crew_accepted_at ? `${crew} hasn't accepted yet` : `${crew}, accepted`];
    add(await teamTo(s.salesperson_id, "digest"), `<b>${s.delivery_date === today ? "Today" : "Tomorrow"}</b>: deliver the ${escapeHtml(productWhat(s))} to ${escapeHtml(c.name ?? "")}${c.cell ? `, ${escapeHtml(c.cell)}` : ""}${c.city_pc ? `, ${escapeHtml(c.city_pc)}` : ""} (${escapeHtml(flags.join(", "))}). ${s.delivery_date === tomorrow ? "Call them today to confirm the time." : ""}`);
    if (s.delivery_date !== tomorrow) continue;
    if (s.delivery_team_id && s.crew_reminded_for !== tomorrow) {
      await crewEmail(s.id, "tomorrow", s.delivery_team_id);
      await db.from("sales").update({ crew_reminded_for: tomorrow }).eq("id", s.id); done.crew++;
    }
    if (c.email && s.customer_reminded_for !== tomorrow) {
      try {
        await sendEmail({
          from: FROM, to: c.email, reply_to: REPLY_TO, subject: "Your Zen arrives tomorrow",
          html: emailShell({ preheader: "Delivery is tomorrow. Here's how to get ready.", body: `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p><p>Your ${escapeHtml(productWhat(s))} arrives tomorrow, <b>${escapeHtml(dayLong(s.delivery_date))}</b>. We'll call you today to confirm the time.</p>
${h("Before we arrive")}<ul style="padding-left:20px;margin:8px 0 16px"><li style="margin-bottom:6px">Clear the path from the street to the spot, which means we can set it in place without a hitch.</li><li style="margin-bottom:6px">Make sure the base is finished and level.</li><li style="margin-bottom:6px">Unlock the gate and keep pets inside while we work.</li><li>Have someone home so we can show you where everything is.</li></ul>
<p>The checklist in your <a href="${SITE_URL}/assets/docs/aquazen-pre-delivery-guide.pdf">pre-delivery guide</a> covers everything.</p>${Number(s.balance) > 0 && !s.balance_paid_at ? `<p>Your balance of ${money(s.balance)} is still showing as owing. Please pay it before we arrive: ${button(await payLinkFor(s), "Pay my balance")}</p>` : ""}
<p style="color:${MUTED}">Anything at all, call or text 236-304-4424.</p><p>Shaun</p>` }),
        });
        done.customer++;
      } catch (e) { console.error("customer delivery reminder", e); }
      await db.from("sales").update({ customer_reminded_for: tomorrow }).eq("id", s.id);
    }
  }

  // Balances owing before a booked delivery.
  const in14 = vanDate(14), in5 = vanDate(5);
  const { data: owe } = await db.from("sales").select("*, customers(name, email, cell)").gt("balance", 0).is("balance_paid_at", null).not("deposit_paid_at", "is", null)
    .eq("balance_method", "before_delivery").not("delivery_date", "is", null).gte("delivery_date", today).lte("delivery_date", in14).neq("status", "delivered").neq("status", "cancelled");
  for (const s of owe ?? []) {
    if (amountDue(s)?.kind !== "balance") continue;
    add(await teamTo(s.salesperson_id, "digest"), `${escapeHtml(s.customers?.name ?? "")}: balance of ${money(s.balance)} still owing, delivery ${escapeHtml(dayLong(s.delivery_date))} (agreement #${s.number})`, true);
    if (!s.customers?.email) continue;
    const second = s.delivery_date <= in5 && s.balance_reminded_1_at && !s.balance_reminded_2_at;
    if (!s.balance_reminded_1_at || second) {
      try {
        await sendBalanceEmail(s, !!second);
        await db.from("sales").update(second ? { balance_reminded_2_at: new Date().toISOString() } : { balance_reminded_1_at: new Date().toISOString() }).eq("id", s.id);
        await logEvent(s.id, second ? "balance_reminder_2" : "balance_reminder_1", null, { to: s.customers.email });
        done.balance++;
      } catch (e) { console.error("balance reminder", e); }
    }
  }

  // Leads ready to go cold: 10+ tries over 7+ days with no reply. The owner decides with one tap.
  for (const c of await readyForCold()) add(await teamTo(c.created_by, "digest"), `${escapeHtml(c.name || "A lead")}: ${c.tries} tries over ${c.days} days, no reply yet`, "cold");

  // One morning email per person, once a day, only when there's something on.
  const { data: last } = await db.from("settings").select("v").eq("k", "digest_last").maybeSingle();
  if (last?.v !== today && Object.keys(digest).length) {
    for (const [to, d] of Object.entries(digest)) {
      try {
        await sendEmail({
          from: NOAH_FROM, to, reply_to: NOAH_REPLY, subject: `Today and tomorrow at AquaZen (${new Date().toLocaleDateString("en-CA", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" })})`,
          html: emailShell({ team: true, preheader: "Consultations, deliveries and balances to confirm.", body:
            (d.lines.length ? `${h("On the calendar")}<ul style="padding-left:20px">${d.lines.map((l) => `<li style="margin-bottom:8px">${l}</li>`).join("")}</ul>` : "") +
            (d.cold.length ? `${h("Ready to go cold")}<p style="color:${MUTED}">No reply after at least 10 tries over a week. Open them and tap Move to Cold to start the drip emails, or keep trying.</p><ul style="padding-left:20px">${d.cold.map((l) => `<li style="margin-bottom:8px">${l}</li>`).join("")}</ul>` : "") +
            (d.owing.length ? `${h("Balances owing before delivery")}<p style="color:${MUTED}">The customer gets an automatic reminder two weeks out and again five days out.</p><ul style="padding-left:20px">${d.owing.map((l) => `<li style="margin-bottom:8px">${l}</li>`).join("")}</ul>` : "") +
            button(`${SITE_URL}/staff/`, "Open the back office") }),
        });
        done.digest++;
      } catch (e) { console.error("digest", e); }
    }
    await db.from("settings").upsert({ k: "digest_last", v: today });
  }
  return new Response(JSON.stringify({ ok: true, today, ...done }), { headers: { "Content-Type": "application/json" } });
}

// ---- Unqualified and Cold leads, and the Cold drip (Dec 10, 2026, Shaun) ----
// Cold = 10+ contact tries (calls, voicemails, texts, emails) over 7+ days since their last reply, with no reply.
const COLD_TRIES = 10, COLD_DAYS = 7, DRIP_WEEKLY = 4;
const TRY_KINDS = ["call", "voicemail", "text", "email"];
async function readyForCold() {
  const db = admin();
  const { data: cs } = await db.from("customers").select("id, name, created_by, last_reply_at, customer_contacts(kind, at), sales(status)")
    .is("cold_at", null).is("unqualified_at", null).limit(2000);
  const out: { id: string; name: string; created_by: string | null; tries: number; days: number }[] = [];
  for (const c of cs ?? []) {
    if ((c.sales ?? []).some((s: { status: string }) => s.status !== "draft" && s.status !== "cancelled")) continue;
    const since = c.last_reply_at ? Date.parse(c.last_reply_at) : 0;
    const tries = (c.customer_contacts ?? []).filter((x: { kind: string; at: string }) => TRY_KINDS.includes(x.kind) && Date.parse(x.at) > since).map((x: { at: string }) => Date.parse(x.at));
    if (tries.length < COLD_TRIES) continue;
    const days = Math.floor((Date.now() - Math.min(...tries)) / 864e5);
    if (days >= COLD_DAYS) out.push({ id: c.id, name: c.name, created_by: c.created_by, tries: tries.length, days });
  }
  return out;
}
type Drip = { subject: string; body: string; approved: boolean };
async function dripEmails(): Promise<Drip[]> {
  const { data } = await admin().from("settings").select("v").eq("k", "drip_emails").maybeSingle();
  try { const a = JSON.parse(data?.v || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
}
function dripHtml(d: Drip, first: string, token: string) {
  const fill = (t: string) => t.replace(/\{first\}/g, first || "there");
  const paras = fill(d.body).split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>").replace(/(https:\/\/aquazen\.ca[^\s<]*)/g, '<a href="$1">$1</a>')}</p>`).join("");
  return { subject: fill(d.subject), html: emailShell({ preheader: fill(d.subject), body: paras +
    `<p style="color:${MUTED};font-size:12px;margin-top:28px">You're getting this because you asked AquaZen about a hot tub. <a href="${SITE_URL}/unsubscribe/?t=${token}" style="color:${MUTED}">Stop these emails</a>. AquaZen, Burnaby, BC.</p>` }) };
}
// The schedule: step 0..3 a week apart, then a month apart, cycling through the monthly emails.
function dripPick(list: Drip[], step: number) {
  if (step < DRIP_WEEKLY) return list[step];
  const monthly = list.slice(DRIP_WEEKLY);
  return monthly.length ? monthly[(step - DRIP_WEEKLY) % monthly.length] : undefined;
}
// Daily from pg_cron (x-cron-secret). Sends the next drip email to every Cold lead that's due, if that email is approved.
async function route_drip(req: Request): Promise<Response> {
  const db = admin();
  const { data: ok } = await db.rpc("check_cron_secret", { s: req.headers.get("x-cron-secret") ?? "" });
  if (!ok) return new Response("Forbidden", { status: 403 });
  const list = await dripEmails();
  const { data: cs } = await db.from("customers").select("id, name, email, drip_step, drip_token, sales(status)")
    .not("cold_at", "is", null).is("unqualified_at", null).is("drip_unsub_at", null).not("email", "is", null)
    .lte("drip_next_at", new Date().toISOString()).limit(200);
  let sent = 0, waiting = 0;
  for (const c of cs ?? []) {
    if ((c.sales ?? []).some((s: { status: string }) => s.status !== "draft" && s.status !== "cancelled")) continue;
    const d = dripPick(list, c.drip_step);
    if (!d || !d.approved || !d.subject || !d.body) { waiting++; continue; }
    try {
      const m = dripHtml(d, firstNameOf(c.name || ""), c.drip_token);
      await sendEmail({ from: FROM, to: c.email, reply_to: REPLY_TO, subject: m.subject, html: m.html });
      const next = c.drip_step + 1;
      await db.from("customers").update({ drip_step: next, drip_next_at: new Date(Date.now() + (next < DRIP_WEEKLY ? 7 : 30) * 864e5).toISOString() }).eq("id", c.id);
      await db.from("customer_contacts").insert({ customer_id: c.id, kind: "drip", note: m.subject });
      sent++;
    } catch (e) { console.error("drip", c.id, e); }
  }
  return new Response(JSON.stringify({ sent, waiting }), { headers: { "Content-Type": "application/json" } });
}
// Public: the unsubscribe link in every drip email. POST {t}.
async function route_drip_unsub(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const b = await req.json().catch(() => ({}));
  const t = String(b.t ?? "");
  if (!/^[0-9a-f]{32}$/.test(t)) return json(req, { error: "That link isn't right." }, 400);
  const db = admin();
  const { data: c } = await db.from("customers").select("id, drip_unsub_at").eq("drip_token", t).maybeSingle();
  if (!c) return json(req, { error: "That link isn't right." }, 404);
  if (!c.drip_unsub_at) {
    await db.from("customers").update({ drip_unsub_at: new Date().toISOString(), drip_next_at: null }).eq("id", c.id);
    await db.from("customer_contacts").insert({ customer_id: c.id, kind: "drip", note: "Unsubscribed from the drip emails" });
  }
  return json(req, { ok: true });
}
// Admins: read and save the drip emails. GET -> {emails}. POST {emails} (subject, body, approved).
async function route_drip_emails(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || me.profile.role !== "admin") return jsonAuth(req, { error: "Only admins can change the drip emails." }, 403);
  if (req.method === "GET") return jsonAuth(req, { emails: await dripEmails(), weekly: DRIP_WEEKLY });
  const b = await req.json().catch(() => ({}));
  if (!Array.isArray(b.emails)) return jsonAuth(req, { error: "Nothing to save." }, 400);
  // deno-lint-ignore no-explicit-any
  const emails = b.emails.slice(0, 20).map((d: any) => ({ subject: String(d.subject ?? "").slice(0, 200), body: String(d.body ?? "").slice(0, 6000), approved: !!d.approved }));
  await admin().from("settings").upsert({ k: "drip_emails", v: JSON.stringify(emails) });
  return jsonAuth(req, { ok: true, emails });
}
// Admins: send one drip email to themselves to see it. POST {i}.
async function route_drip_test(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || me.profile.role !== "admin") return jsonAuth(req, { error: "Admins only." }, 403);
  const b = await req.json().catch(() => ({}));
  const d = (await dripEmails())[Number(b.i)];
  if (!d) return jsonAuth(req, { error: "Save it first." }, 400);
  const m = dripHtml(d, firstNameOf(me.profile.full_name || ""), "0".repeat(32));
  await sendEmail({ from: FROM, to: me.profile.email, reply_to: REPLY_TO, subject: `[Test] ${m.subject}`, html: m.html });
  return jsonAuth(req, { ok: true, to: me.profile.email });
}

// ---- Getting ready for delivery, in the customer's account (Dec 10, 2026, Shaun) ----
const READY_ITEMS = ["spot", "base", "power", "path", "photos"];
// POST {sale_id, ticks?: {key: bool}, notes?, photos?: [dataUrl], slot?, remove?: [path], send?: true}
// With only sale_id it reads. The customer's photos join the access photos the sales team and the crew see.
async function route_portal_ready(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: sale } = await db.from("sales").select("id, number, status, salesperson_id, delivery_team_id, customer_id, tub_make, tub_model, product_type, sauna_model, customers(id, name, email, city_pc, access_notes, access_wiring, access_crane, access_photo_paths, access_photo_notes, access_customer_notes, ready, access_sent_at)").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!sale || !(await customerSales(me)).ids.includes(sale.customer_id)) return jsonAuth(req, { error: "We couldn't find that hot tub on your account." }, 404);
  // deno-lint-ignore no-explicit-any
  const c: any = sale.customers;
  const patch: Record<string, unknown> = {};
  if (b.ticks && typeof b.ticks === "object") {
    const ready = { ...(c.ready ?? {}) };
    for (const k of READY_ITEMS) if (k in b.ticks) ready[k] = b.ticks[k] === true;
    patch.ready = ready;
  }
  if (b.notes !== undefined) patch.access_customer_notes = String(b.notes ?? "").trim().slice(0, 3000) || null;
  const saved = await saveAccessPhotos(c, b);
  if (saved.error) return jsonAuth(req, { error: saved.error }, saved.code ?? 400);
  if (saved.changed) patch.access_photo_paths = saved.paths;
  if (b.send === true) patch.access_sent_at = new Date().toISOString();
  if (Object.keys(patch).length) {
    const { error } = await db.from("customers").update(patch).eq("id", c.id);
    if (error) return jsonAuth(req, { error: "Couldn't save that. Please try again." }, 500);
  }
  const now = { ...c, ...patch };
  if (b.send === true) {
    // The salesperson and admins see it's in; the crew gets the access email if one is assigned.
    try {
      const to = await teamTo(sale.salesperson_id), have = new Set((now.access_photo_paths ?? []).map(accessSlotOf));
      const missing = ACCESS_NEEDED.filter((k) => !have.has(k)).map((k) => ACCESS_SLOTS[k]);
      if (to.length) await sendEmail({
        from: NOAH_FROM, to, reply_to: c.email || REPLY_TO, subject: `${c.name} sent their delivery photos (agreement #${sale.number})`,
        html: emailShell({ team: true, preheader: "Access photos and notes from the customer.", body:
          `<p><b>${escapeHtml(c.name)}</b>${c.city_pc ? ` in ${escapeHtml(c.city_pc)}` : ""} sent their Delivery Prep checklist for the ${escapeHtml(productWhat(sale))}.</p>
<p>Photos: <b>${(now.access_photo_paths ?? []).length}</b>${missing.length ? `<br>Still missing: ${escapeHtml(missing.join(", "))}` : "<br>Every photo we need is in."}</p>
${now.access_customer_notes ? `<p style="white-space:pre-line"><b>Their notes:</b> ${escapeHtml(now.access_customer_notes)}</p>` : ""}
<p>Check them, add your own notes on the sale, and look for stairs or anything that needs a crane.</p>${button(`${SITE_URL}/staff/#sale-${sale.id}`, "Open the sale")}` }),
      });
      if (sale.delivery_team_id && !["delivered", "cancelled"].includes(sale.status)) await crewEmail(sale.id, "access", sale.delivery_team_id);
      await logEvent(sale.id, "access_sent", me.user.id, { photos: (now.access_photo_paths ?? []).length });
    } catch (e) { console.error("ready send", e); }
  }
  return jsonAuth(req, { ok: true, sent: b.send === true, access: await accessOf(now), needed: ACCESS_NEEDED });
}

// ---- Shopper accounts and the cart (Dec 14, 2026, Shaun: "like Amazon") ----
// After the five questions people save their two to an AquaZen profile: a real login (role customer) from the first
// save, so their research, builds and cart follow them to any device, and the same account becomes their owner account
// when they buy. customer_segments (033) tells shoppers, owners and leads apart for content.
// No password needed (Dec 15, 2026, Shaun): the profile is saved with first name, email and phone. We make the login
// with a random password they never see and sign them in on that device (a one-time token_hash for verifyOtp). Their
// "Back to my hot tub" email link carries customers.profile_token, which never expires and signs them in anywhere
// while they're shopping. Owners (a sale past draft) sign in with a password: the signed email has the set-up link.
// POST {action:"signup", email, first, phone?, password?, saved?, cart?}  public; the lead function has already saved the lead.
// POST {action:"token", t}  public: their link -> {token_hash} (or {owner:true} once they own a hot tub).
// POST {action:"link", email, next?}  public: email them their link (at most once every 5 minutes).
// POST {action:"get"}  signed in: {first, saved, cart, coupon, assess, owner}
// POST {action:"save", saved?, cart?}  signed in.
function cleanSaved(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object") return {};
  const s = JSON.stringify(v);
  return s.length > 20000 ? {} : JSON.parse(s);
}
const randomPw = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) => x.toString(16).padStart(2, "0")).join("");
// deno-lint-ignore no-explicit-any
async function oneTimeSignIn(db: any, email: string): Promise<string | null> {
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (error) { console.error("shopper link", error); return null; }
  return data?.properties?.hashed_token ?? null;
}
// deno-lint-ignore no-explicit-any
async function isOwner(db: any, email: string, userId?: string | null): Promise<boolean> {
  const { data: cs } = await db.from("customers").select("id").or(`email.ilike.${email.replace(/[,()]/g, "")}${userId ? `,user_id.eq.${userId}` : ""}`);
  const ids = (cs ?? []).map((x: { id: string }) => x.id);
  if (!ids.length) return false;
  const { count } = await db.from("sales").select("id", { count: "exact", head: true }).in("customer_id", ids).not("status", "in", "(draft,cancelled,awaiting_customer)");
  return (count ?? 0) > 0;
}
// deno-lint-ignore no-explicit-any
async function sendProfileLink(db: any, c: any, next: string): Promise<boolean> {
  if (c.login_link_at && Date.now() - new Date(c.login_link_at).getTime() < 5 * 60 * 1000) return true;
  await db.from("customers").update({ login_link_at: new Date().toISOString() }).eq("id", c.id);
  const first = firstNameOf(c.name ?? "");
  const owner = await isOwner(db, String(c.email ?? ""), c.user_id);
  const q = /^\/your-hot-tub\/\?[^<>"']*$/.test(next) ? next.slice("/your-hot-tub/".length) : "?";
  const href = owner ? `${SITE_URL}/login/` : `${SITE_URL}/your-hot-tub/${q}${q.length > 1 ? "&" : ""}p=${c.profile_token}`;
  const body = owner
    ? `<h1 style="font-size:24px;margin:0 0 12px">Welcome back${first ? `, ${escapeHtml(first)}` : ""}.</h1><p style="margin:0">Your hot tub is yours now, so your account is protected with a password. Sign in at aquazen.ca/login, or tap "Forgot your password?" there to set a new one.</p>${button(href, "Sign in to my account")}`
    : `<h1 style="font-size:24px;margin:0 0 12px">Here's your way back${first ? `, ${escapeHtml(first)}` : ""}.</h1><p style="margin:0">Tap the button and you're straight back in your AquaZen profile: your two, your build, your cart and your $500 off, right where you left them. It works on any phone or computer, and no password is needed.</p>${button(href, "Back to my hot tub")}<p style="margin:0">Keep this email: the button always works. Questions? Reply, or call or text me at 236-304-4424.</p><p style="margin:18px 0 0">Talk soon,<br><strong>Shaun McAvoy</strong><br>AquaZen, Burnaby, BC</p>`;
  try {
    await sendEmail({ from: FROM, to: [c.email], reply_to: REPLY_TO, subject: owner ? "Sign in to your AquaZen account" : "Your way back to your hot tub", html: emailShell({ preheader: owner ? "Sign in with your password." : "One tap and you're back in your AquaZen profile.", body }) });
    return true;
  } catch (e) { console.error("profile link email", e); return false; }
}
async function route_shopper(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const b = await req.json().catch(() => ({}));
  const db = admin();
  if (b.action === "signup") {
    const email = String(b.email ?? "").trim().toLowerCase(), first = String(b.first ?? "").trim().slice(0, 60);
    const chosen = String(b.password ?? ""), pw = chosen.length >= 8 ? chosen : randomPw();
    const phone = String(b.phone ?? "").trim().slice(0, 40);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return jsonAuth(req, { error: "Add your email." }, 400);
    if (!first) return jsonAuth(req, { error: "Add your first name." }, 400);
    const { data: prof } = await db.from("profiles").select("id, role").eq("email", email).maybeSingle();
    if (prof) {
      // Someone already has a login with this email. We can't sign them in from a form, so we email them their link.
      const { data: c } = await db.from("customers").select("id, name, email, user_id, profile_token, login_link_at").ilike("email", email).order("created_at", { ascending: false }).limit(1).maybeSingle();
      const sent = c && prof.role === "customer" ? await sendProfileLink(db, c, String(b.next ?? "")) : false;
      return jsonAuth(req, { exists: true, emailed: sent, error: sent ? "" : "You already have an AquaZen account with this email. Sign in at aquazen.ca/login." }, 409);
    }
    const { data: u, error } = await db.auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: { full_name: first, role: "customer" } });
    if (error || !u.user) { console.error("shopper signup", error); return jsonAuth(req, { error: "We couldn't create your profile. Please try again, or call or text 236-304-4424." }, 500); }
    await db.from("profiles").update({ full_name: first, ...(chosen.length >= 8 ? { password_set_at: new Date().toISOString() } : {}) }).eq("id", u.user.id).then(() => {}, () => {});
    // Their customer record (made by the lead function a moment ago), linked to the login.
    const { data: c } = await db.from("customers").select("id, saved").ilike("email", email).order("created_at", { ascending: false }).limit(1).maybeSingle();
    // Permission to email and text, with the exact words they agreed to (CASL needs the record).
    const okE = !!b.email_ok, okS = !!b.sms_ok && !!phone;
    const consent = { email_ok: okE, sms_ok: okS, consent_at: okE || okS ? new Date().toISOString() : null, consent_text: okE || okS ? String(b.consent_text ?? "").slice(0, 400) : null };
    const patch = { ...consent, user_id: u.user.id, account_at: new Date().toISOString(), saved: { ...(c?.saved ?? {}), ...cleanSaved(b.saved) }, cart: b.cart && typeof b.cart === "object" ? cleanSaved(b.cart) : null };
    if (c) await db.from("customers").update(patch).eq("id", c.id);
    else await db.from("customers").insert({ name: first, email, cell: phone || null, heard_about: "Website: saved to their profile", ...patch });
    return jsonAuth(req, { ok: true, token_hash: await oneTimeSignIn(db, email) });
  }
  if (b.action === "token") {
    const t = String(b.t ?? "");
    if (!/^[0-9a-f-]{36}$/.test(t)) return jsonAuth(req, { error: "This link isn't valid." }, 404);
    const { data: c } = await db.from("customers").select("id, name, email, user_id, account_at").eq("profile_token", t).maybeSingle();
    if (!c?.email) return jsonAuth(req, { error: "This link isn't valid." }, 404);
    const email = String(c.email).toLowerCase();
    const { data: prof } = await db.from("profiles").select("id, role").eq("email", email).maybeSingle();
    if (prof && prof.role !== "customer") return jsonAuth(req, { error: "Please sign in at aquazen.ca/login." }, 403);
    if (await isOwner(db, email, c.user_id)) return jsonAuth(req, { owner: true });
    let uid = prof?.id ?? c.user_id ?? null;
    if (!uid) {
      // They saved their two before profiles were made: make the login now.
      const { data: u, error } = await db.auth.admin.createUser({ email, password: randomPw(), email_confirm: true, user_metadata: { full_name: c.name ?? "", role: "customer" } });
      if (error || !u.user) { console.error("token signup", error); return jsonAuth(req, { error: "We couldn't open your profile. Call or text 236-304-4424." }, 500); }
      uid = u.user.id;
    }
    if (c.user_id !== uid || !c.account_at) await db.from("customers").update({ user_id: uid, account_at: c.account_at ?? new Date().toISOString() }).eq("id", c.id);
    const th = await oneTimeSignIn(db, email);
    return th ? jsonAuth(req, { token_hash: th }) : jsonAuth(req, { error: "We couldn't open your profile. Call or text 236-304-4424." }, 500);
  }
  if (b.action === "link") {
    const email = String(b.email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return jsonAuth(req, { error: "Add your email." }, 400);
    const { data: c } = await db.from("customers").select("id, name, email, user_id, profile_token, login_link_at").ilike("email", email).order("created_at", { ascending: false }).limit(1).maybeSingle();
    // Same answer whether or not we know the email, so the form can't be used to check who's a customer.
    if (c) await sendProfileLink(db, c, String(b.next ?? ""));
    return jsonAuth(req, { ok: true });
  }
  const me = await caller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in." }, 401);
  const { data: cs } = await db.from("customers").select("id, name, coupon, assess_token, saved, cart, user_id").eq("user_id", me.user.id).order("created_at", { ascending: false });
  // deno-lint-ignore no-explicit-any
  let c: any = cs?.[0];
  if (!c && me.profile.role === "customer") {
    // An older owner account, or a login made before its customer record: find them by email.
    const { data: byEmail } = await db.from("customers").select("id, name, coupon, assess_token, saved, cart, user_id").ilike("email", me.user.email ?? "").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (byEmail) { await db.from("customers").update({ user_id: me.user.id }).eq("id", byEmail.id); c = byEmail; }
  }
  if (b.action === "save") {
    if (!c) return jsonAuth(req, { error: "We couldn't find your profile." }, 404);
    const patch: Record<string, unknown> = {};
    if (b.saved !== undefined) patch.saved = { ...(c.saved ?? {}), ...cleanSaved(b.saved) };
    if (b.cart !== undefined) patch.cart = b.cart && typeof b.cart === "object" ? cleanSaved(b.cart) : null;
    if (Object.keys(patch).length) await db.from("customers").update(patch).eq("id", c.id);
    return jsonAuth(req, { ok: true });
  }
  let owner = false;
  if (c) {
    const { count } = await db.from("sales").select("id", { count: "exact", head: true }).in("customer_id", (cs ?? [c]).map((x: { id: string }) => x.id)).not("status", "in", "(draft,cancelled,awaiting_customer)");
    owner = (count ?? 0) > 0;
  }
  return jsonAuth(req, { first: firstNameOf(me.profile.full_name ?? c?.name ?? ""), saved: c?.saved ?? {}, cart: c?.cart ?? null, coupon: c?.coupon ?? null, assess: c?.assess_token ?? null, owner });
}

// ---- Free delivery assessment (Save my two, Dec 14, 2026) ----
// A lead (no account) opens /assess/?t=<customers.assess_token> from their "Your two hot tubs are saved" email and adds
// access photos to their own customer record, the same slots as Delivery Prep. Send tells the leads team.
// GET ?t= -> {first, photos, needed, sent_at, notes}; POST {t, photos?: [dataUrl], slot?, remove?: [path], notes?, send?}
async function route_assess(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const db = admin();
  const fields = "id, name, email, cell, city_pc, coupon, access_photo_paths, access_customer_notes, access_sent_at";
  const load = async (t: string) => {
    if (!/^[0-9a-f-]{36}$/.test(t)) return null;
    const { data } = await db.from("customers").select(fields).eq("assess_token", t).maybeSingle();
    return data;
  };
  const bad = () => json(req, { error: "This link isn't valid. Call or text Shaun at 236-304-4424." }, 404);
  const out = async (c: any) => ({ first: firstNameOf(c.name ?? ""), photos: (await accessItems(c.access_photo_paths ?? [])).map((x) => ({ path: x.path, url: x.url, slot: x.slot })), needed: ACCESS_NEEDED, notes: c.access_customer_notes ?? "", sent_at: c.access_sent_at ?? null });
  if (req.method === "GET") {
    const c = await load(new URL(req.url).searchParams.get("t") ?? "");
    return c ? json(req, await out(c)) : bad();
  }
  const b = await req.json().catch(() => ({}));
  // deno-lint-ignore no-explicit-any
  const c: any = await load(String(b.t ?? ""));
  if (!c) return bad();
  const patch: Record<string, unknown> = {};
  if (b.notes !== undefined) patch.access_customer_notes = String(b.notes ?? "").trim().slice(0, 3000) || null;
  const saved = await saveAccessPhotos(c, b);
  if (saved.error) return json(req, { error: saved.error }, saved.code ?? 400);
  if (saved.changed) patch.access_photo_paths = saved.paths;
  if (b.send === true) patch.access_sent_at = new Date().toISOString();
  if (Object.keys(patch).length) {
    const { error } = await db.from("customers").update(patch).eq("id", c.id);
    if (error) return json(req, { error: "Couldn't save that. Please try again." }, 500);
  }
  const now = { ...c, ...patch };
  if (b.send === true) {
    try {
      const to = await leadsTo();
      const n = (now.access_photo_paths ?? []).length;
      await sendEmail({
        from: NOAH_FROM, to, reply_to: c.email || REPLY_TO, subject: `${c.name} sent photos for a free delivery assessment`,
        html: emailShell({ team: true, preheader: "Photos of their spot and the way in, from Save my two.", body:
          `<p><b>${escapeHtml(c.name)}</b>${c.city_pc ? ` in ${escapeHtml(c.city_pc)}` : ""} saved their two hot tubs and sent <b>${n}</b> photo${n === 1 ? "" : "s"} of their spot and the way in for a free delivery assessment.</p>
${now.access_customer_notes ? `<p style="white-space:pre-line"><b>Their notes:</b> ${escapeHtml(now.access_customer_notes)}</p>` : ""}
<p>Look them over, then call${c.cell ? ` (${escapeHtml(c.cell)})` : ""} or email them which hot tub fits and how we'd get it there. It's a warm lead: they've done the work.</p>${button(`${SITE_URL}/staff/#cust-${c.id}`, "Open the customer")}` }),
      });
    } catch (e) { console.error("assess send", e); }
  }
  return json(req, { ok: true, sent: b.send === true, ...(await out(now)) });
}

// ---- Documents room uploads (Dec 10, 2026, Shaun) ----
// Admins add PDFs (straight to storage through a signed upload link) and choose who sees them:
// everyone, the sales team, or the delivery crews.
const DOC_AUD: Record<string, string> = { all: "Everyone", sales: "Sales team", crew: "Delivery crews" };
// deno-lint-ignore no-explicit-any
const docSees = (me: any, aud: string) => me.profile.role === "admin" || aud === "all" || (aud === "sales" && me.profile.role === "staff") || (aud === "crew" && me.profile.role === "delivery");
// POST {}  The documents this person can see, with links that last a day.
async function route_docs_list(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || !["admin", "staff", "delivery"].includes(me.profile.role)) return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const db = admin();
  const { data } = await db.from("documents").select("id, title, note, path, size, audience, created_at").order("created_at", { ascending: false });
  const mine = (data ?? []).filter((d) => docSees(me, d.audience));
  const { data: urls } = mine.length ? await db.storage.from("documents").createSignedUrls(mine.map((d) => d.path), 86400) : { data: [] };
  return jsonAuth(req, { docs: mine.map((d, i) => ({ ...d, who: DOC_AUD[d.audience], url: urls?.[i]?.signedUrl ?? "" })), admin: me.profile.role === "admin" });
}
// POST {action: "start", name} -> {path, token}; {action: "add", path, title, note?, audience, size?}; {action: "delete", id}
async function route_docs_manage(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || me.profile.role !== "admin") return jsonAuth(req, { error: "Only an admin can add or remove documents." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  if (b.action === "start") {
    const safe = String(b.name ?? "document").toLowerCase().replace(/\.pdf$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "document";
    const path = `${Date.now()}-${safe}.pdf`;
    const { data, error } = await db.storage.from("documents").createSignedUploadUrl(path);
    if (error || !data) return jsonAuth(req, { error: "Couldn't start the upload." }, 500);
    return jsonAuth(req, { path, token: data.token });
  }
  if (b.action === "add") {
    const path = String(b.path ?? ""), title = String(b.title ?? "").trim().slice(0, 120);
    if (!/^\d+-[a-z0-9-]+\.pdf$/.test(path)) return jsonAuth(req, { error: "That upload wasn't found." }, 400);
    if (!title) return jsonAuth(req, { error: "Give the document a name." }, 400);
    const audience = DOC_AUD[String(b.audience)] ? String(b.audience) : "all";
    const { data, error } = await db.from("documents").insert({ title, note: String(b.note ?? "").trim().slice(0, 300) || null, path, size: Number(b.size) || null, audience, created_by: me.user.id }).select("id").single();
    if (error) return jsonAuth(req, { error: "Couldn't save the document." }, 500);
    return jsonAuth(req, { ok: true, id: data.id });
  }
  if (b.action === "update") {
    const patch: Record<string, unknown> = {};
    if (b.audience !== undefined) { if (!DOC_AUD[String(b.audience)]) return jsonAuth(req, { error: "Choose who sees it." }, 400); patch.audience = String(b.audience); }
    if (b.title !== undefined) { const t = String(b.title).trim().slice(0, 120); if (!t) return jsonAuth(req, { error: "Give the document a name." }, 400); patch.title = t; }
    if (b.note !== undefined) patch.note = String(b.note ?? "").trim().slice(0, 300) || null;
    const { data, error } = await db.from("documents").update(patch).eq("id", String(b.id ?? "")).select("id").maybeSingle();
    if (error || !data) return jsonAuth(req, { error: "Couldn't update the document." }, 404);
    return jsonAuth(req, { ok: true, who: patch.audience ? DOC_AUD[patch.audience as string] : undefined });
  }
  if (b.action === "delete") {
    const { data: d } = await db.from("documents").select("id, path").eq("id", String(b.id ?? "")).maybeSingle();
    if (!d) return jsonAuth(req, { error: "Document not found." }, 404);
    await db.storage.from("documents").remove([d.path]);
    await db.from("documents").delete().eq("id", d.id);
    return jsonAuth(req, { ok: true });
  }
  return jsonAuth(req, { error: "Unknown action." }, 400);
}

// ---- Plan the delivery before they buy (Dec 15, 2026, Shaun: "I have to have a plan in place before he buys") ----
// A crew is assigned to the CUSTOMER (customers.delivery_team_id), so the access photos and notes reach them before
// there's a sale, and they send back their plan (customers.crew_plan). When the customer signs, the sale takes this
// crew (afterSigned) and the crew gets the job as usual. Crews see these under "Plan a delivery" in Deliveries.
// The crew sees the customer's name, phone and address (Shaun, Dec 15, 2026), and only the size and weight of the
// hot tubs they're considering: never prices, the deal or anything about money.
// deno-lint-ignore no-explicit-any
// The hot tubs they're considering (Dec 15, 2026, Shaun): the preferred one, then option B, as the sales team set them
// on the customer page (customers.plan_tubs); until then, what the customer saved in their profile.
function planTubs(c: any): string[] {
  const out: string[] = [];
  const add = (k: unknown) => { const sp = TUB_SPECS[String(k ?? "").toLowerCase().trim()]; if (sp && !out.includes(sp.name) && out.length < 2) out.push(sp.name); };
  if ((c.plan_tubs ?? []).length) { for (const k of c.plan_tubs) add(k); return out; }
  add(c.cart?.slug);
  for (const k of (c.saved?.picks ?? [])) add(k);
  return out;
}
// Only the size and the weight (Shaun): what the crew needs to plan the move.
// deno-lint-ignore no-explicit-any
function planSpecs(c: any): string {
  return planTubs(c).map((n, i) => { const sp = TUB_SPECS[n.toLowerCase()]; return `${i ? "Option B" : "Preferred"}: the ${n}${sp ? `, ${sp.size}, ${sp.dry}` : ""}`; }).join("\n");
}
// deno-lint-ignore no-explicit-any
async function planFor(c: any, role: string) {
  const out: Record<string, unknown> = {
    customer_id: c.id, address: c.address ?? "", city_pc: c.city_pc ?? "", tubs: planTubs(c), specs: planSpecs(c),
    access: await accessOf(c), plan: c.crew_plan ?? "", plan_at: c.crew_plan_at ?? null, team_id: c.delivery_team_id, crew: await teamName(c.delivery_team_id), assigned_at: c.plan_assigned_at ?? null,
    // The crew sees the customer's name, phone and address (Shaun, Dec 15, 2026), never the deal.
    name: c.name ?? "", cell: c.cell ?? "", email: role === "delivery" ? "" : c.email ?? "", slugs: (c.plan_tubs ?? []),
  };
  return out;
}
const PLAN_FIELDS = "id, name, cell, email, address, city_pc, created_by, saved, cart, plan_tubs, delivery_team_id, crew_plan, crew_plan_at, plan_assigned_at, access_notes, access_wiring, access_crane, access_photo_paths, access_photo_notes, access_customer_notes, ready, access_sent_at";
// deno-lint-ignore no-explicit-any
async function sold(db: any, customerId: string): Promise<boolean> {
  const { count } = await db.from("sales").select("id", { count: "exact", head: true }).eq("customer_id", customerId).not("status", "in", "(draft,cancelled,awaiting_customer)");
  return (count ?? 0) > 0;
}
// deno-lint-ignore no-explicit-any
async function planEmail(c: any, kind: "new" | "moved" | "access", teamId: string, by = "") {
  try {
    const { data: t } = await admin().from("profiles").select("full_name, email").eq("id", teamId).maybeSingle();
    if (!t?.email) return;
    const first = firstNameOf(t.full_name || "") || "there";
    const where = [c.address, c.city_pc].filter(Boolean).join(", ");
    if (kind === "moved") {
      await sendEmail({ from: NOAH_FROM, to: t.email, reply_to: REPLY_TO, subject: `No longer needed: delivery plan${c.city_pc ? ` in ${c.city_pc}` : ""}`,
        html: emailShell({ preheader: "Another crew is planning this one.", body: `<p>Hi ${escapeHtml(first)},</p><p>The delivery plan${where ? ` for ${escapeHtml(c.city_pc || where)}` : ""} has moved to another crew, so there's nothing for you to do on this one. Thanks for being ready.</p><p>Noah<br><span style="color:${MUTED}">AquaZen's Internet Manager. Noah is an AI; reply and it goes to Shaun.</span></p>` }) });
      return;
    }
    const tubs = planTubs(c);
    const row = (k: string, v: string) => v ? `<tr><td style="padding:6px 12px 6px 0;color:${MUTED};vertical-align:top;white-space:nowrap">${k}</td><td style="padding:6px 0;white-space:pre-line"><b>${escapeHtml(v)}</b></td></tr>` : "";
    const table = `<table style="border-collapse:collapse;font-size:15px;margin:8px 0 16px">${row("Customer", c.name || "")}${row("Phone", c.cell || "")}${row("Where", where || "Address to come")}${row(tubs.length > 1 ? "Hot tubs" : "Hot tub", planSpecs(c) || "Not chosen yet")}${row("Electrical", c.access_wiring ? WIRING[c.access_wiring] ?? "" : "")}${row("Crane", c.access_crane ? "Yes, a crane may be needed" : "")}</table>`;
    const shots = await accessItems(c.access_photo_paths ?? [], 7 * 86400);
    const access = (c.access_notes || c.access_customer_notes || shots.length) ? `${h("Access")}${c.access_notes ? `<p style="white-space:pre-line">${escapeHtml(c.access_notes)}</p>` : ""}${c.access_customer_notes ? `<p style="white-space:pre-line"><b>From the customer:</b> ${escapeHtml(c.access_customer_notes)}</p>` : ""}${shots.length ? `<p>${shots.map((p) => `<a href="${p.url}" style="display:inline-block;margin:0 6px 6px 0;text-decoration:none;color:#1d1d1f;font-size:12px;vertical-align:top"><img src="${p.url}" width="160" style="display:block;width:160px;height:120px;object-fit:cover;border-radius:8px" alt="${escapeHtml(ACCESS_SLOTS[p.slot] ?? "Access photo")}">${escapeHtml(ACCESS_SLOTS[p.slot] ?? "")}</a>`).join("")}</p>` : ""}` : `<p>No access photos yet. We'll send them as soon as we have them.</p>`;
    const subject = kind === "new" ? `Plan a delivery${c.city_pc ? ` in ${c.city_pc}` : ""}` : `Access updated: delivery plan${c.city_pc ? ` in ${c.city_pc}` : ""}`;
    const intro = kind === "new"
      ? `<p>${by ? escapeHtml(by) : "The sales team"} is working with a customer who hasn't bought yet, and we want the delivery planned before they do, so there are no surprises. Please look at the photos and notes, then send back your plan in your portal: how you'll get it in, the crew and equipment you'll need, and anything that worries you (a crane, a tight gate, steps).</p>`
      : `<p>We've updated what to expect at this delivery. Please check your plan still works.</p>`;
    await sendEmail({ from: NOAH_FROM, to: t.email, reply_to: REPLY_TO, subject,
      html: emailShell({ preheader: "Have a look and send back your plan.", body: `<p>Hi ${escapeHtml(first)},</p>${intro}${table}${access}${button(`${SITE_URL}/staff/#deliveries`, "Open it and send my plan")}<p>Noah<br><span style="color:${MUTED}">AquaZen's Internet Manager. Noah is an AI; reply and it goes to Shaun.</span></p>` }) });
  } catch (e) { console.error("plan email", e); }
}
// POST {customer_id, team_id?|null, tubs?: [preferred slug, option B slug]}  Staff assign (or change) the crew planning
// this customer's delivery, and/or the hot tubs they're considering. Changing the tubs emails the crew the new sizes.
async function route_plan_assign(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me || me.profile.role === "delivery") return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: c } = await db.from("customers").select(PLAN_FIELDS).eq("id", String(b.customer_id ?? "")).maybeSingle();
  if (!c) return jsonAuth(req, { error: "Customer not found." }, 404);
  if (me.profile.role === "staff" && c.created_by !== me.user.id) {
    const { count } = await db.from("sales").select("id", { count: "exact", head: true }).eq("customer_id", c.id).eq("salesperson_id", me.user.id);
    if (!count) return jsonAuth(req, { error: "This isn't your customer." }, 403);
  }
  if (Array.isArray(b.tubs)) {
    const tubs = [...new Set((b.tubs as unknown[]).map((x) => String(x ?? "").toLowerCase().trim()).filter((k) => TUB_SPECS[k]))].slice(0, 2);
    const same = JSON.stringify(tubs) === JSON.stringify(c.plan_tubs ?? []);
    await db.from("customers").update({ plan_tubs: tubs.length ? tubs : null }).eq("id", c.id);
    c.plan_tubs = tubs;
    if (!same && c.delivery_team_id && "team_id" in b === false) await planEmail(c, "access", c.delivery_team_id);
    if (!("team_id" in b)) return jsonAuth(req, { ok: true, team_id: c.delivery_team_id ?? null, crew: await teamName(c.delivery_team_id ?? null), tubs, specs: planSpecs(c) });
  }
  let team: string | null = null;
  if (b.team_id) {
    const { data: t } = await db.from("profiles").select("id, role, active").eq("id", String(b.team_id)).maybeSingle();
    if (!t || t.role !== "delivery" || !t.active) return jsonAuth(req, { error: "That delivery crew wasn't found." }, 400);
    team = t.id;
  }
  const before = c.delivery_team_id ?? null;
  if (team !== before) {
    await db.from("customers").update({ delivery_team_id: team, plan_assigned_at: team ? new Date().toISOString() : null, ...(team ? {} : { crew_plan: null, crew_plan_at: null }) }).eq("id", c.id);
    if (before) await planEmail(c, "moved", before);
    if (team) await planEmail(c, "new", team, firstNameOf(me.profile.full_name || ""));
  }
  return jsonAuth(req, { ok: true, team_id: team, crew: await teamName(team), tubs: c.plan_tubs ?? [], specs: planSpecs(c) });
}
// POST {customer_id, plan}  The crew sends back their delivery plan. The salesperson and admins get it by email.
async function route_plan_note(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: c } = await db.from("customers").select(PLAN_FIELDS).eq("id", String(b.customer_id ?? "")).maybeSingle();
  if (!c) return jsonAuth(req, { error: "Not found." }, 404);
  if (me.profile.role === "delivery" ? c.delivery_team_id !== me.user.id : (me.profile.role === "staff" && c.created_by !== me.user.id)) return jsonAuth(req, { error: "This plan isn't assigned to you." }, 403);
  const plan = String(b.plan ?? "").trim().slice(0, 4000);
  if (!plan) return jsonAuth(req, { error: "Write your plan first." }, 400);
  const at = new Date().toISOString();
  await db.from("customers").update({ crew_plan: plan, crew_plan_at: at }).eq("id", c.id);
  try {
    const to = await teamTo(c.created_by);
    const crew = (await teamName(c.delivery_team_id)) || "The delivery crew";
    if (to.length) await sendEmail({ from: NOAH_FROM, to, reply_to: NOAH_REPLY, subject: `Delivery plan in: ${c.name || "a lead"}${c.city_pc ? `, ${c.city_pc}` : ""}`,
      html: emailShell({ team: true, preheader: `${crew} sent their plan.`, body: `<p><b>${escapeHtml(crew)}</b> sent their delivery plan for <b>${escapeHtml(c.name || "a lead")}</b>${c.city_pc ? ` in ${escapeHtml(c.city_pc)}` : ""}:</p><p style="white-space:pre-line;padding:14px 18px;background:#f5f5f7;border-radius:12px">${escapeHtml(plan)}</p>${button(`${SITE_URL}/staff/#cust-${c.id}`, "Open the customer")}` }) });
  } catch (e) { console.error("plan note email", e); }
  return jsonAuth(req, { ok: true, plan, plan_at: at });
}

// ---- Delivery partner onboarding (Dec 15, 2026, Shaun) ----
// deno-lint-ignore no-explicit-any
function crewContactLine(t: any): string {
  if (!t?.contact_with && !t?.contact_name) return "";
  // contact_with is who phones them (Shaun, Dec 15, 2026); contact_by is how they like to be reached.
  const who = t.contact_with === "shaun" ? "Shaun only" : "the salesperson on the deal";
  const how = t.contact_by === "phone" ? "a phone call" : t.contact_by === "email" ? "email" : "";
  return `Contact: ${[t.contact_name, t.contact_phone, t.contact_email].filter(Boolean).join(", ")}. Calls from ${who}.${how ? ` Prefers ${how}.` : ""}`;
}
const CREW_FIELDS = "id, role, full_name, email, company_name, contact_name, contact_phone, contact_email, contact_with, contact_by, onboarded_at";
// POST {} reads; POST {company_name, contact_name, contact_phone, contact_email, contact_with, contact_by} saves.
// A delivery crew's own details. The first save completes onboarding and tells Shaun.
async function route_crew_profile(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || me.profile.role !== "delivery") return jsonAuth(req, { error: "Please sign in as a delivery partner." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  if (b.blackout && typeof b.blackout === "object") {
    // Days they can't work (Dec 15, 2026): weekdays every week, and specific dates.
    const days = [...new Set(((b.blackout.days ?? []) as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
    const dates = [...new Set(((b.blackout.dates ?? []) as unknown[]).map(String).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= vanDate(-1)))].sort().slice(0, 400);
    const { error } = await db.from("profiles").update({ blackout_days: days, blackout_dates: dates }).eq("id", me.user.id);
    if (error) return jsonAuth(req, { error: "Couldn't save your days off." }, 500);
    return jsonAuth(req, { ok: true, blackout: { days, dates } });
  }
  if (b.company_name === undefined) {
    const { data } = await db.from("profiles").select(CREW_FIELDS).eq("id", me.user.id).maybeSingle();
    return jsonAuth(req, { profile: data });
  }
  const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
  const patch = {
    company_name: clip(b.company_name, 100), contact_name: clip(b.contact_name, 100), contact_phone: clip(b.contact_phone, 40), contact_email: clip(b.contact_email, 160).toLowerCase(),
    contact_with: b.contact_with === "shaun" ? "shaun" : "sales", contact_by: b.contact_by === "phone" ? "phone" : "email",
  };
  if (!patch.company_name) return jsonAuth(req, { error: "Add your company name." }, 400);
  if (!patch.contact_name) return jsonAuth(req, { error: "Add the name of the person we should contact." }, 400);
  if (patch.contact_phone.replace(/\D/g, "").length < 10) return jsonAuth(req, { error: "Add a phone number with the area code." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(patch.contact_email)) return jsonAuth(req, { error: "Add an email address." }, 400);
  const first = !me.profile.onboarded_at;
  const { error } = await db.from("profiles").update({ ...patch, ...(first ? { onboarded_at: new Date().toISOString() } : {}) }).eq("id", me.user.id);
  if (error) return jsonAuth(req, { error: "Couldn't save your details. Please try again." }, 500);
  if (first) {
    try {
      const to = await teamTo(null);
      if (to.length) await sendEmail({ from: NOAH_FROM, to, reply_to: patch.contact_email, subject: `New delivery partner: ${patch.company_name}`,
        html: emailShell({ team: true, preheader: `${patch.company_name} finished setting up.`, body: `<p><b>${escapeHtml(patch.company_name)}</b> just set up their delivery partner account.</p><p>${escapeHtml(crewContactLine(patch))}</p><p>Phone: <a href="tel:${escapeHtml(patch.contact_phone.replace(/[^\d+]/g, ""))}">${escapeHtml(patch.contact_phone)}</a><br>Email: ${escapeHtml(patch.contact_email)}</p><p>They now show as "${escapeHtml(patch.company_name)}" when you assign a delivery crew.</p>${button(`${SITE_URL}/staff/#team`, "Open Team")}` }) });
    } catch (e) { console.error("crew onboarded email", e); }
  }
  const { data } = await db.from("profiles").select(CREW_FIELDS).eq("id", me.user.id).maybeSingle();
  return jsonAuth(req, { ok: true, profile: data });
}

// ---- Notes on access photos (Dec 15, 2026, Shaun: "how wide are the steps, can the fence post be removed") ----
// A short conversation per photo. A crew note: Noah emails the salesperson working the deal. A sales team answer:
// Noah emails the crew.
// POST {customer_id | sale_id, path, text}
async function route_photo_note(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  let custId = String(b.customer_id ?? "");
  if (b.sale_id) { const { data } = await db.from("sales").select("customer_id").eq("id", String(b.sale_id)).maybeSingle(); custId = data?.customer_id ?? ""; }
  const { data: c } = await db.from("customers").select("id, name, city_pc, created_by, delivery_team_id, access_photo_paths, access_photo_notes").eq("id", custId).maybeSingle();
  if (!c) return jsonAuth(req, { error: "Customer not found." }, 404);
  const path = String(b.path ?? "");
  if (!(c.access_photo_paths ?? []).includes(path)) return jsonAuth(req, { error: "That photo isn't there any more." }, 404);
  const text = String(b.text ?? "").trim().slice(0, 1000);
  if (!text) return jsonAuth(req, { error: "Write your note first." }, 400);
  const { data: open } = await db.from("sales").select("id, number, salesperson_id, delivery_team_id, status, tub_model").eq("customer_id", c.id).not("status", "in", "(draft,cancelled)").order("created_at", { ascending: false });
  const live = (open ?? []).filter((x) => x.status !== "delivered");
  const crews = new Set<string>([...(c.delivery_team_id ? [c.delivery_team_id] : []), ...live.map((x) => x.delivery_team_id).filter(Boolean) as string[]]);
  const isCrew = me.profile.role === "delivery";
  if (isCrew && !crews.has(me.user.id)) return jsonAuth(req, { error: "This delivery isn't assigned to you." }, 403);
  const salesperson = live.find((x) => x.salesperson_id)?.salesperson_id ?? c.created_by ?? null;
  if (me.profile.role === "staff" && me.user.id !== salesperson && c.created_by !== me.user.id) return jsonAuth(req, { error: "This isn't your customer." }, 403);
  const who = isCrew ? ((await teamName(me.user.id)) || "The delivery crew") : (firstNameOf(me.profile.full_name || "") || "AquaZen");
  const at = new Date().toISOString();
  const notes = { ...(c.access_photo_notes ?? {}) } as Record<string, unknown[]>;
  notes[path] = [...((notes[path] as unknown[]) ?? []), { by: me.user.id, who, crew: isCrew, text, at }].slice(-30);
  const { error } = await db.from("customers").update({ access_photo_notes: notes }).eq("id", c.id);
  if (error) return jsonAuth(req, { error: "Couldn't save the note." }, 500);
  const label = ACCESS_SLOTS[accessSlotOf(path)] ?? "Access photo";
  const [shot] = await accessItems([path], 7 * 86400);
  const pic = shot ? `<p><a href="${shot.url}"><img src="${shot.url}" width="280" style="display:block;width:280px;max-width:100%;border-radius:10px" alt="${escapeHtml(label)}"></a></p>` : "";
  const thread = (notes[path] as { who: string; text: string }[]).slice(-6).map((n) => `<p style="margin:0 0 8px"><b>${escapeHtml(n.who)}:</b> ${escapeHtml(n.text)}</p>`).join("");
  let emailed = false;
  try {
    if (isCrew) {
      // Always the salesperson working the deal (Shaun, Dec 15, 2026); contact_with is only about who phones the crew.
      const to = await teamTo(salesperson);
      const sale = live[0];
      const open1 = sale ? `${SITE_URL}/staff/#sale-${sale.id}` : `${SITE_URL}/staff/#cust-${c.id}`;
      if (to.length) {
        await sendEmail({ from: NOAH_FROM, to, reply_to: NOAH_REPLY, subject: `${who} has a question: ${label}${c.name ? `, ${c.name}` : ""}`,
          html: emailShell({ team: true, preheader: text.slice(0, 90), body: `<p><b>${escapeHtml(who)}</b> added a note to the <b>${escapeHtml(label)}</b> photo for <b>${escapeHtml(c.name || "a customer")}</b>${c.city_pc ? ` in ${escapeHtml(c.city_pc)}` : ""}:</p><p style="padding:14px 18px;background:#f5f5f7;border-radius:12px;white-space:pre-line">${escapeHtml(text)}</p>${pic}<p>Answer under the photo in the access card and tap Save. Noah emails your answer to the crew.</p>${button(open1, "Open it and answer")}` }) });
        emailed = true;
      }
    } else {
      for (const t of crews) {
        const { data: tp } = await db.from("profiles").select("full_name, contact_name, contact_email, email").eq("id", t).maybeSingle();
        const to = [tp?.contact_email || tp?.email].filter(Boolean) as string[];
        if (!to.length) continue;
        await sendEmail({ from: NOAH_FROM, to, reply_to: REPLY_TO, subject: `Answer from ${who}: ${label}${c.city_pc ? `, ${c.city_pc}` : ""}`,
          html: emailShell({ preheader: text.slice(0, 90), body: `<p>Hi ${escapeHtml(firstNameOf(tp?.contact_name || tp?.full_name || "") || "there")},</p><p><b>${escapeHtml(who)}</b> answered about the <b>${escapeHtml(label)}</b> photo for ${escapeHtml(c.name || "the customer")}${c.city_pc ? ` in ${escapeHtml(c.city_pc)}` : ""}:</p>${pic}<div style="padding:14px 18px;background:#f5f5f7;border-radius:12px">${thread}</div>${button(`${SITE_URL}/staff/#deliveries`, "Open it in your portal")}<p>Noah<br><span style="color:${MUTED}">AquaZen's Internet Manager. Noah is an AI; reply and it goes to Shaun.</span></p>` }) });
        emailed = true;
      }
    }
  } catch (e) { console.error("photo note email", e); }
  return jsonAuth(req, { ok: true, emailed, talk: notes[path] });
}

// A crew's days off (Dec 15, 2026): is this day blocked, every week or on the date?
// deno-lint-ignore no-explicit-any
function crewOff(p: any, day: string): boolean {
  if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const wd = new Date(`${day}T12:00:00Z`).getUTCDay();
  return (p.blackout_days ?? []).includes(wd) || (p.blackout_dates ?? []).includes(day);
}
// ---- The delivery calendar (Dec 15, 2026, Shaun) ----
// POST {} -> {days: [{date, items: [{id?, city, tub, crew, mine, status}]}]}  Booked deliveries from a month back to
// four months ahead. Everyone with Deliveries sees the whole schedule; a crew sees the details of its own jobs only.
async function route_delivery_calendar(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me) return jsonAuth(req, { error: "Please sign in." }, 401);
  const from = vanDate(-35), to = vanDate(125);
  const { data } = await admin().from("sales").select("id, number, status, delivery_date, delivery_team_id, salesperson_id, tub_make, tub_model, product_type, crew_accepted_at, customers(name, city_pc)")
    .gte("delivery_date", from).lte("delivery_date", to).not("status", "in", "(draft,cancelled,awaiting_customer)").order("delivery_date");
  const crewNames: Record<string, string> = {};
  const items = [];
  for (const s of data ?? []) {
    const crewId = s.delivery_team_id as string | null;
    if (crewId && !(crewId in crewNames)) crewNames[crewId] = await teamName(crewId);
    const mine = me.profile.role === "delivery" ? crewId === me.user.id : me.profile.role === "admin" || s.salesperson_id === me.user.id;
    // deno-lint-ignore no-explicit-any
    const cu: any = s.customers ?? {};
    const city = String(cu.city_pc ?? "").replace(/\s+[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i, "");
    items.push({ date: s.delivery_date, id: mine ? s.id : null, number: mine ? s.number : null, name: mine ? cu.name ?? "" : "", city, tub: [s.tub_make, s.tub_model].filter(Boolean).join(" ") || productNoun(s), crew: crewId ? crewNames[crewId] : "No crew yet", mine, delivered: s.status === "delivered", accepted: !!s.crew_accepted_at });
  }
  // Crews' days off: a crew gets its own; the sales team sees every crew's.
  let bq = admin().from("profiles").select("id, full_name, email, company_name, blackout_days, blackout_dates").eq("role", "delivery").eq("active", true);
  if (me.profile.role === "delivery") bq = bq.eq("id", me.user.id);
  const blackouts = ((await bq).data ?? []).map((p) => ({ id: p.id, name: p.company_name || p.full_name || p.email, days: p.blackout_days ?? [], dates: (p.blackout_dates ?? []).filter((d: string) => d >= vanDate(-35)) }));
  return jsonAuth(req, { items, today: vanDate(0), blackouts });
}

// POST {}  Delivery crews the sales team can assign (active delivery logins).
async function route_delivery_teams(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me || me.profile.role === "delivery") return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const { data } = await admin().from("profiles").select("id, full_name, email, company_name, contact_name, contact_phone, contact_email, contact_with, contact_by").eq("role", "delivery").eq("active", true).order("full_name");
  // The company name the crew gave at onboarding is the name the sales team sees (Dec 15, 2026).
  return jsonAuth(req, { teams: (data ?? []).map((t) => ({ id: t.id, name: t.company_name || t.full_name || t.email, contact: crewContactLine(t) })).sort((a, b) => a.name.localeCompare(b.name)) });
}

// POST {sale_id, team_id|null}  Assign (or change) the crew on a sale.
async function route_delivery_assign(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me || me.profile.role === "delivery") return jsonAuth(req, { error: "Please sign in as staff." }, 401);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: sale } = await db.from("sales").select("id, salesperson_id, status, delivery_team_id").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!sale) return jsonAuth(req, { error: "Sale not found." }, 404);
  if (!canDeliver(me, sale)) return jsonAuth(req, { error: "This isn't your sale." }, 403);
  let team: string | null = null;
  if (b.team_id) {
    const { data: t } = await db.from("profiles").select("id, role, active").eq("id", String(b.team_id)).maybeSingle();
    if (!t || t.role !== "delivery" || !t.active) return jsonAuth(req, { error: "That delivery crew wasn't found." }, 400);
    team = t.id;
  }
  const before = (sale as { delivery_team_id?: string | null }).delivery_team_id ?? null;
  await db.from("sales").update(team !== before ? { delivery_team_id: team, crew_accepted_at: null } : { delivery_team_id: team }).eq("id", sale.id);
  // Noah lets the crew know (Shaun, Dec 9, 2026): the new crew gets the job, the old crew hears it moved.
  if (team !== before && sale.status !== "delivered") {
    if (before) await crewEmail(sale.id, "moved", before);
    if (team) await crewEmail(sale.id, "new", team);
  }
  // If it's already delivered and the customer hasn't rated yet, the rating follows the new crew.
  await db.from("delivery_reviews").update({ team_id: team }).eq("sale_id", sale.id).is("submitted_at", null);
  await logEvent(sale.id, "delivery_team", me.user.id, { team });
  return jsonAuth(req, { ok: true, team_id: team, team: await teamName(team) });
}

// From pg_cron every two minutes (x-cron-secret): the thank-you and rating request, ten minutes after delivery, once.
async function route_review_requests(req: Request): Promise<Response> {
  const db = admin();
  const { data: ok } = await db.rpc("check_cron_secret", { s: req.headers.get("x-cron-secret") ?? "" });
  if (!ok) return new Response("Forbidden", { status: 403 });
  const { data: due } = await db.from("delivery_reviews").select("id, token, sale_id, sales(*, customers(*))").is("emailed_at", null).lte("send_after", new Date().toISOString()).limit(20);
  let sent = 0;
  for (const r of due ?? []) {
    // deno-lint-ignore no-explicit-any
    const sale: any = r.sales, c = sale?.customers;
    await db.from("delivery_reviews").update({ emailed_at: new Date().toISOString() }).eq("id", r.id);
    if (!c?.email) continue;
    const first = firstNameOf(c.name), url = (n: number) => `${SITE_URL}/review/?t=${r.token}&r=${n}`;
    const starRow = [1, 2, 3, 4, 5].map((n) => `<a href="${url(n)}" style="display:inline-block;text-decoration:none;font-size:40px;line-height:1;color:#f0bf33;padding:0 3px" aria-label="${n} star${n > 1 ? "s" : ""}">★</a>`).join("");
    try {
      await sendEmail({
        from: FROM, to: c.email, reply_to: REPLY_TO, subject: `Thank you, ${first}. Welcome to the AquaZen family.`,
        html: emailShell({ preheader: "Thank you for trusting us with your Zen. How did our delivery team do?", body:
          `<p>Hi ${escapeHtml(first)},</p>
<p>Thank you. Truly. Choosing your hot tub is the first step of your Zen, and you trusted us with it. That means a lot to Tovi and me, and to the whole team that brought your ${escapeHtml(productNoun(sale))} home today.</p>
<p>Your first evening is close: once it's connected, filled and hot, it's warm water, a deep breath, and nowhere else to be. We hope it's the first of many.</p>
${h("How did our delivery team do?")}
<p>Our delivery team works hard to make delivery day easy, and the best way we can thank them is to tell them how they did. Tap a star to rate them. It takes about 30 seconds, and it goes straight to Tovi and me.</p>
<p style="text-align:center;margin:18px 0 8px">${starRow}</p>
<p style="text-align:center;margin:0 0 18px;color:${MUTED};font-size:14px">1 star is poor, 5 stars is amazing</p>
${button(url(5), "Rate our delivery team")}
<p>And if anything about today wasn't right, tell me. I'd rather fix it now than have you live with it.</p>
<p style="color:${MUTED}">Call or text me any time at 236-304-4424.</p><p>Shaun</p>` }),
      });
      await logEvent(r.sale_id, "review_requested", null, {});
      sent++;
    } catch (e) { console.error("review-requests", r.id, e); }
  }
  return new Response(`sent ${sent}`);
}

// Public. GET ?t=  what to show on the rating page.  POST {t, professionalism, attitude, competency, notes}  save it once.
async function route_review(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const db = admin();
  const load = async (t: string) => {
    if (!/^[0-9a-f]{40}$/.test(t)) return null;
    const { data } = await db.from("delivery_reviews").select("*, sales(id, number, product_type, tub_make, tub_model, sauna_model, customers(name, email))").eq("token", t).maybeSingle();
    return data;
  };
  if (req.method === "GET") {
    const r = await load(new URL(req.url).searchParams.get("t") ?? "");
    if (!r) return json(req, { error: "This rating link isn't valid. Call or text Shaun at 236-304-4424." }, 404);
    // deno-lint-ignore no-explicit-any
    const sale: any = r.sales;
    return json(req, { first: firstNameOf(sale?.customers?.name ?? ""), what: productWhat(sale), done: !!r.submitted_at });
  }
  const b = await req.json().catch(() => ({}));
  const r = await load(String(b.t ?? ""));
  if (!r) return json(req, { error: "This rating link isn't valid. Call or text Shaun at 236-304-4424." }, 404);
  if (r.submitted_at) return json(req, { error: "We already have your rating. Thank you!" }, 409);
  const vals: Record<string, number> = {};
  for (const k of RATE_KEYS) {
    const v = Math.round(Number(b[k]));
    if (!(v >= 1 && v <= 5)) return json(req, { error: `Choose 1 to 5 stars for ${RATE_LABEL[k].toLowerCase()}.` }, 400);
    vals[k] = v;
  }
  const notes = String(b.notes ?? "").trim().slice(0, 3000) || null;
  await db.from("delivery_reviews").update({ ...vals, notes, submitted_at: new Date().toISOString() }).eq("id", r.id);
  // deno-lint-ignore no-explicit-any
  const sale: any = r.sales, team = await teamName(r.team_id);
  await logEvent(r.sale_id, "review_received", null, vals);
  try {
    const to = await staffEmails("reviews");
    const avg = avgOf(vals);
    await sendEmail({
      from: NOAH_FROM, reply_to: NOAH_REPLY, to, subject: `Delivery rating ${avg.toFixed(1)} of 5: ${sale?.customers?.name ?? "a customer"}${team ? " · " + team : ""}`,
      html: emailShell({ team: true, preheader: `${team || "The delivery team"}: ${RATE_KEYS.map((k) => RATE_LABEL[k] + " " + vals[k]).join(", ")}`, body:
        `<p style="font-size:26px;font-weight:700;margin:6px 0 4px">${avg.toFixed(1)} out of 5</p>
<p style="margin:0 0 14px;color:${MUTED}">${escapeHtml(sale?.customers?.name ?? "")} rated ${escapeHtml(team || "the delivery team (no crew was assigned)")} for sale #${sale?.number ?? ""}, ${escapeHtml(productWhat(sale))}.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:16px">${RATE_KEYS.map((k) => `<tr><td style="padding:4px 16px 4px 0">${RATE_LABEL[k]}</td><td style="color:#d9a40b;font-size:20px;letter-spacing:2px">${stars(vals[k])}</td><td style="padding-left:10px">${vals[k]}</td></tr>`).join("")}</table>
${notes ? h("What they said") + `<p style="background:#f5f5f7;border-radius:12px;padding:12px 14px">${escapeHtml(notes).replace(/\n/g, "<br>")}</p><p style="color:${MUTED}">The crew doesn't see these notes unless you share them.</p>` : ""}
${button(`${SITE_URL}/staff/#deliveries`, notes ? "Open it and choose whether to share" : "See all ratings")}` }),
    });
  } catch (e) { console.error("review report", e); }
  return json(req, { ok: true });
}

// POST {team_id?}  A crew's running record (Dec 9, 2026, Shaun: every delivery they've done, how many, and their
// rating in each category, so they feel appreciated and we have a delivery rating to sell with). Delivery logins see
// their own; admins see everyone's, with a line per crew.
async function route_my_ratings(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await deliveryCaller(req);
  if (!me || me.profile.role === "staff") return jsonAuth(req, { error: "Please sign in." }, 401);
  const b = await req.json().catch(() => ({}));
  const isAdmin = me.profile.role === "admin", db = admin();
  // Every delivered tub; the crew is the one assigned, or the crew login that marked it delivered.
  const { data: sales } = await db.from("sales").select("id, number, product_type, tub_make, tub_model, sauna_model, delivered_at, delivered_by, delivery_team_id, customers(name, city_pc)")
    .eq("status", "delivered").order("delivered_at", { ascending: false }).limit(2000);
  const { data: revs } = await db.from("delivery_reviews").select("id, sale_id, team_id, emailed_at, submitted_at, professionalism, attitude, competency, notes, share_notes").limit(5000);
  const bySale: Record<string, any> = {}; // deno-lint-ignore no-explicit-any
  for (const r of revs ?? []) bySale[r.sale_id] = r;
  const crewIds = new Set<string>();
  const { data: crewRows } = await db.from("profiles").select("id, full_name, email").eq("role", "delivery");
  const names: Record<string, string> = {};
  for (const c of crewRows ?? []) { names[c.id] = c.full_name || c.email; crewIds.add(c.id); }
  // deno-lint-ignore no-explicit-any
  const crewOf = (s: any) => bySale[s.id]?.team_id ?? s.delivery_team_id ?? (crewIds.has(s.delivered_by) ? s.delivered_by : null);
  // deno-lint-ignore no-explicit-any
  let rows = (sales ?? []).map((s: any) => ({ s, r: bySale[s.id] ?? null, crew: crewOf(s) }));
  if (!isAdmin) rows = rows.filter((x) => x.crew === me.user.id);
  else if (b.team_id) rows = rows.filter((x) => x.crew === String(b.team_id));
  const items = rows.map(({ s, r, crew }) => ({
    id: r?.id ?? null, team: crew ? names[crew] ?? "" : "", customer: isAdmin ? s.customers?.name : firstNameOf(s.customers?.name ?? ""),
    town: s.customers?.city_pc ?? "", what: productWhat(s), delivered_at: s.delivered_at,
    rated: !!r?.submitted_at, asked: !!r?.emailed_at, professionalism: r?.professionalism ?? null, attitude: r?.attitude ?? null, competency: r?.competency ?? null,
    notes: r && (isAdmin || r.share_notes) ? r.notes : null, has_notes: !!r?.notes, shared: !!r?.share_notes,
  }));
  // deno-lint-ignore no-explicit-any
  const sum = (list: any[]) => {
    const rated = list.filter((x) => x.rated);
    const mean = (k: string) => rated.length ? rated.reduce((a, x) => a + Number(x[k]), 0) / rated.length : null;
    return { delivered: list.length, rated: rated.length, five_star: rated.filter((x) => avgOf(x) >= 4.75).length,
      professionalism: mean("professionalism"), attitude: mean("attitude"), competency: mean("competency"),
      overall: rated.length ? rated.reduce((a, x) => a + avgOf(x), 0) / rated.length : null };
  };
  const crews = isAdmin ? Object.keys(names).map((id) => ({ id, name: names[id], ...sum(items.filter((x, i) => rows[i].crew === id)) })).filter((c) => c.delivered > 0) : [];
  return jsonAuth(req, { items, summary: sum(items), crews, me: isAdmin ? null : names[me.user.id] ?? me.profile.full_name ?? "" });
}

// POST {id, share}  Admins choose whether the crew sees the customer's notes; sharing emails the crew the note.
async function route_review_share(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await adminOnly(req);
  if (!me) return jsonAuth(req, { error: "Admins only." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: r } = await db.from("delivery_reviews").select("*, sales(number, product_type, tub_make, tub_model, customers(name))").eq("id", String(b.id ?? "")).maybeSingle();
  if (!r) return jsonAuth(req, { error: "Rating not found." }, 404);
  const share = b.share === true;
  await db.from("delivery_reviews").update({ share_notes: share, shared_at: share ? new Date().toISOString() : null }).eq("id", r.id);
  if (share && !r.share_notes && r.notes && r.team_id) {
    const { data: t } = await db.from("profiles").select("email, full_name").eq("id", r.team_id).maybeSingle();
    // deno-lint-ignore no-explicit-any
    const sale: any = r.sales;
    if (t?.email) {
      try {
        await sendEmail({ from: FROM, to: t.email, reply_to: REPLY_TO, subject: `A note from ${firstNameOf(sale?.customers?.name ?? "a customer")} about your delivery`,
          html: emailShell({ preheader: "Shaun shared a customer's note with you.", body:
            `<p>Hi ${escapeHtml(firstNameOf(t.full_name ?? ""))},</p><p>Here's what ${escapeHtml(firstNameOf(sale?.customers?.name ?? ""))} said about delivering their ${escapeHtml(productWhat(sale))}:</p>
<p style="background:#f5f5f7;border-radius:12px;padding:12px 14px">${escapeHtml(r.notes).replace(/\n/g, "<br>")}</p>
<p>${RATE_KEYS.map((k) => `${RATE_LABEL[k]}: <b>${r[k] ?? "-"}</b> of 5`).join(" &middot; ")}</p>
${button(`${SITE_URL}/staff/#deliveries`, "See all my ratings")}<p>Thank you for everything you do.</p><p>Shaun</p>` }) });
      } catch (e) { console.error("review share", e); }
    }
  }
  return jsonAuth(req, { ok: true, share });
}

// One week after delivery: "How are you enjoying your Zen?" Daily from pg_cron (x-cron-secret). Each sale gets it once
// (sales.zen_week_sent_at), 7 to 14 days after delivery, so a missed day still catches up.
async function route_zen_week(req: Request): Promise<Response> {
  const db = admin();
  const { data: ok } = await db.rpc("check_cron_secret", { s: req.headers.get("x-cron-secret") ?? "" });
  if (!ok) return new Response("Forbidden", { status: 403 });
  const now = Date.now();
  const { data: sales } = await db.from("sales").select("*, customers(*)").eq("status", "delivered").is("zen_week_sent_at", null)
    .lte("delivered_at", new Date(now - 7 * 864e5).toISOString()).gte("delivered_at", new Date(now - 14 * 864e5).toISOString()).limit(50);
  let sent = 0;
  for (const sale of sales ?? []) {
    const c = sale.customers;
    await db.from("sales").update({ zen_week_sent_at: new Date().toISOString() }).eq("id", sale.id);
    if (!c?.email) continue;
    try {
      const link = await loginLink(c.email, "/portal/");
      await sendEmail({
        from: FROM, to: c.email, reply_to: REPLY_TO, subject: `How are you enjoying your Zen, ${firstNameOf(c.name)}?`,
        html: emailShell({ preheader: "A week in. A quick check-in, and three things that keep it easy.", body:
          `<p>Hi ${escapeHtml(firstNameOf(c.name))},</p><p>It's been a week since your ${escapeHtml(productWhat(sale))} came home, and I wanted to check in. How are you enjoying your Zen?</p>
<p>I ask because the first week is when the small questions come up, about the water, the controls or the cover, and they're much easier to sort out now than to live with. Nothing is too small to ask.</p>
${h("Three things that keep it easy")}
<p><b>1. Use it most nights.</b> Even twenty minutes. That's the whole point, and the water stays fresher when it's moving.<br>
<b>2. One teaspoon after each soak.</b> Chlorine granules, and the ozone does the rest.<br>
<b>3. Check the water once a week.</b> Your <a href="${SITE_URL}/assets/docs/aquazen-owners-manual.pdf">owner's manual</a> has the full routine, and the water care guide is in your portal.</p>
${button(link, "Open my portal")}
<p>And if you've got a minute, I'd love to hear how your first week went. Just hit reply. I read every one.</p>
<p style="color:${MUTED}">Anything at all, call or text me at 236-304-4424.</p><p>Shaun</p>` }),
      });
      await logEvent(sale.id, "zen_week_sent", null, {});
      sent++;
    } catch (e) { console.error("zen-week", sale.id, e); }
  }
  return new Response(`sent ${sent}`);
}

// POST from pg_cron (x-cron-secret), or {now: true} from an admin in Ad results.
async function route_ads_daily(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const db = admin();
  const me = await caller(req).catch(() => null);
  const manual = !!me && me.profile.role === "admin";
  let morning = false;
  if (manual) morning = !!(await req.clone().json().catch(() => ({}))).morning;
  if (!manual) {
    const { data: ok } = await db.rpc("check_cron_secret", { s: req.headers.get("x-cron-secret") ?? "" });
    if (!ok) return new Response("Forbidden", { status: 403 });
    const now = new Date(), hour = Number(now.toLocaleString("en-CA", { timeZone: "America/Vancouver", hour: "numeric", hour12: false }));
    const today = now.toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
    // 7 pm: today so far. 7 am: all of yesterday (Shaun, Dec 5, 2026: both).
    if (hour !== 19 && hour !== 7) return new Response("not 7 here");
    morning = hour === 7;
    const lastKey = morning ? "ads_report_last_am" : "ads_report_last";
    const { data: last } = await db.from("settings").select("v").eq("k", lastKey).maybeSingle();
    if (last?.v === today) return new Response("already sent");
    const { data: off } = await db.from("settings").select("v").eq("k", "ads_report_on").maybeSingle();
    if (off?.v === "off") return new Response("off");
    await db.from("settings").upsert({ k: lastKey, v: today });
  }
  try {
    const rep = await buildAdReport(morning);
    if (!rep) return manual ? jsonAuth(req, { error: "Meta isn't connected yet." }, 400) : new Response("not connected");
    const to = await staffEmails("ads");
    if (!to.length) return manual ? jsonAuth(req, { error: "Nobody has the ad report turned on. Tick it for someone on the Team page." }, 400) : new Response("no recipients");
    await sendEmail({ from: NOAH_FROM, reply_to: NOAH_REPLY, to, subject: rep.subject, html: emailShell({ team: true, preheader: rep.preheader, body: rep.html }) });
    return manual ? jsonAuth(req, { ok: true, to }) : new Response("sent");
  } catch (e) {
    console.error("ads-daily", e);
    return manual ? jsonAuth(req, { error: `The report didn't send: ${(e as Error).message}` }, 502) : new Response("error", { status: 500 });
  }
}

async function signedAdUrl(path: string): Promise<string> {
  const { data, error } = await admin().storage.from("ads").createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw new Error("Couldn't prepare the file for Meta.");
  return data.signedUrl;
}
const okPath = (p: unknown) => typeof p === "string" && /^[0-9a-f-]{36}\/[\w.-]+\.(png|jpg|mp4|webm)$/i.test(p) ? p : "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// POST {image, video?, caption, facebook, instagram}  Publish an approved ad as a post on the Page and/or Instagram.
// Admins: put pictures (public https URLs, e.g. aquazen.ca posters) onto the Page as unpublished photos and return
// their Facebook image URLs, so they can be attached to posts already scheduled in Meta Business Suite.
async function route_social_images(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await adminOnly(req);
  if (!me) return jsonAuth(req, { error: "Admins only." }, 403);
  const b = await req.json().catch(() => ({}));
  const urls: string[] = (Array.isArray(b.urls) ? b.urls : []).filter((u: unknown) => typeof u === "string" && /^https:\/\/aquazen\.ca\/assets\/(img|video)\//.test(u as string)).slice(0, 30);
  if (!urls.length) return jsonAuth(req, { error: "No pictures." }, 400);
  const s = await metaSettings();
  const ptoken = await pageToken();
  const out: { url: string; src?: string; error?: string }[] = [];
  for (const url of urls) {
    try {
      if (/\.mp4$/i.test(url)) {
        // A video goes up as an unpublished Page video; its fbcdn source is what Business Suite can load.
        const v = await graph(`${s.page}/videos`, ptoken, { file_url: url, published: false }, "POST");
        let src = "";
        for (let i = 0; i < 20 && !src; i++) {
          const f = await graph(v.id, ptoken, { fields: "source" }).catch(() => ({}));
          src = f.source || "";
          if (!src) await sleep(3000);
        }
        out.push({ url, src: src || undefined, error: src ? undefined : `Video ${v.id} is still processing; try again in a minute.` });
        continue;
      }
      const r = await graph(`${s.page}/photos`, ptoken, { url, published: false, temporary: true }, "POST");
      const im = await graph(r.id, ptoken, { fields: "images" });
      const best = (im.images || []).sort((a: any, c: any) => c.width - a.width)[0];
      out.push({ url, src: best?.source });
    } catch (e) { out.push({ url, error: (e as Error).message }); }
  }
  return jsonAuth(req, { images: out });
}

async function route_meta_post(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "ads");
  if (!me) return jsonAuth(req, { error: "You don't have the Ads menu." }, 403);
  const token = Deno.env.get("META_TOKEN");
  if (!token) return jsonAuth(req, { error: "Meta isn't connected yet." }, 400);
  const b = await req.json().catch(() => ({}));
  const image = okPath(b.image), video = okPath(b.video);
  const caption = String(b.caption ?? "").replace(/\s*[—–]\s*/g, ", ").slice(0, 2000);
  if (!image && !video) return jsonAuth(req, { error: "No ad came through." }, 400);
  const s = await metaSettings();
  const done: Record<string, string> = {}, failed: Record<string, string> = {};
  const mediaUrl = await signedAdUrl(video || image);

  if (b.facebook) {
    try {
      if (!s.page) throw new Error("Pick your Facebook Page first.");
      const pg = await graph(s.page, token, { fields: "access_token" });
      const r = video
        ? await graph(`${s.page}/videos`, pg.access_token, { file_url: mediaUrl, description: caption }, "POST")
        : await graph(`${s.page}/photos`, pg.access_token, { url: mediaUrl, caption }, "POST");
      done.facebook = r.post_id || r.id;
    } catch (e) { failed.facebook = (e as Error).message; }
  }
  if (b.instagram) {
    try {
      if (!s.ig) throw new Error("Your Facebook Page doesn't have an Instagram business account linked.");
      const c = await graph(`${s.ig}/media`, token, video ? { media_type: "REELS", video_url: mediaUrl, caption } : { image_url: mediaUrl, caption }, "POST");
      // Instagram needs a moment to prepare pictures as well as videos before they can be published.
      for (let i = 0; i < (video ? 30 : 15); i++) {
        const st = await graph(c.id, token, { fields: "status_code" }).catch(() => ({}));
        if (st.status_code === "FINISHED") break;
        if (st.status_code === "ERROR") throw new Error(`Instagram couldn't process the ${video ? "video" : "picture"}.`);
        await sleep(i < 3 ? 2000 : 3000);
      }
      // If it still says "not ready", give it a few more tries.
      let p;
      for (let i = 0; ; i++) {
        try { p = await graph(`${s.ig}/media_publish`, token, { creation_id: c.id }, "POST"); break; }
        catch (e) { if (i >= 4 || !/not ready/i.test((e as Error).message)) throw e; await sleep(4000); }
      }
      done.instagram = p.id;
    } catch (e) { failed.instagram = (e as Error).message; }
  }
  await admin().from("meta_sends").insert({ created_by: me.user.id, kind: "post", headline: String(b.headline ?? "").slice(0, 120), media_path: video || image, result: { done, failed } });
  return jsonAuth(req, { done, failed });
}

// POST {image, video?, headline, caption, link, budget}  Create a complete ad in the ad account, PAUSED. Nothing spends until Shaun turns it on.
async function route_meta_ad(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "ads");
  if (!me) return jsonAuth(req, { error: "You don't have the Ads menu." }, 403);
  const token = Deno.env.get("META_TOKEN");
  if (!token) return jsonAuth(req, { error: "Meta isn't connected yet." }, 400);
  const b = await req.json().catch(() => ({}));
  const image = okPath(b.image), video = okPath(b.video);
  // Carousel: 2 to 10 cards, each a photo from our own site (/assets/img/...) with its own headline.
  // deno-lint-ignore no-explicit-any
  const cards = (Array.isArray(b.cards) ? b.cards : []).slice(0, 10).map((c: any) => ({
    src: /^\/assets\/img\/[\w\/.-]+\.(jpg|jpeg|png)$/i.test(String(c?.src)) ? String(c.src) : "",
    headline: String(c?.headline ?? "").replace(/\s*[—–]\s*/g, ", ").slice(0, 45),
    description: String(c?.description ?? "").replace(/\s*[—–]\s*/g, ", ").slice(0, 30),
  })).filter((c: { src: string; headline: string }) => c.src && c.headline);
  const carousel = cards.length >= 2;
  if (!image && !carousel) return jsonAuth(req, { error: "No ad came through." }, 400);
  const s = await metaSettings();
  if (!s.adAccount || !s.page) return jsonAuth(req, { error: "Pick your Facebook Page and ad account first." }, 400);
  const headline = String(b.headline ?? "").replace(/\s*[—–]\s*/g, ", ").slice(0, 120);
  const message = String(b.caption ?? "").replace(/\s*[—–]\s*/g, ", ").slice(0, 2000);
  // ?from=fbad tags Find your Zen leads as "from a Facebook ad" so Ad results can count them.
  const links: Record<string, string> = { zen: "https://aquazen.ca/how-we-deliver-zen/?from=fbad", visit: "https://aquazen.ca/visit/?from=fbad", quiz: "https://aquazen.ca/find-your-zen/?from=fbad" };
  // "messages" opens a Messenger chat with the Page, where Noah answers. Everything else goes to a page on aquazen.ca.
  const toMessages = String(b.link) === "messages";
  const link = toMessages ? "https://fb.com/messenger_doc/" : links[String(b.link)] || "https://aquazen.ca/?from=fbad";
  const ctaType = (toMessages ? MSG_CTAS : WEB_CTAS).includes(String(b.cta)) ? String(b.cta) : toMessages ? "MESSAGE_PAGE" : "LEARN_MORE";
  const aud = cleanAudience(b.audience);
  if (typeof aud === "string") return jsonAuth(req, { error: aud }, 400);
  const budget = Math.max(5, Math.min(500, Math.round(Number(b.budget) || 20))); // dollars a day
  const act = s.adAccount.startsWith("act_") ? s.adAccount : `act_${s.adAccount}`;
  const day = new Date().toISOString().slice(0, 10);
  const steps: Record<string, string> = {};
  try {
    const upload = async (bytes: Uint8Array) => {
      let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const up = await graph(`${act}/adimages`, token, { bytes: btoa(bin) }, "POST");
      // deno-lint-ignore no-explicit-any
      const h = (Object.values(up.images ?? {})[0] as any)?.hash;
      if (!h) throw new Error("Meta didn't accept the image.");
      return h as string;
    };
    // The image (also the video's cover), or every carousel card's photo.
    let hash = "";
    const cardHashes: string[] = [];
    if (carousel) {
      for (const c of cards) {
        const r = await fetch(`${SITE_URL}${c.src}`);
        if (!r.ok) throw new Error(`Couldn't load ${c.src}.`);
        cardHashes.push(await upload(new Uint8Array(await r.arrayBuffer())));
      }
      hash = cardHashes[0];
    } else {
      hash = await upload(new Uint8Array(await (await admin().storage.from("ads").download(image)).data!.arrayBuffer()));
    }
    let videoId = "";
    if (video) videoId = (await graph(`${act}/advideos`, token, { file_url: await signedAdUrl(video), name: headline }, "POST")).id;

    const camp = await graph(`${act}/campaigns`, token, {
      name: `AquaZen: ${headline}${toMessages ? " (Messenger)" : ""} (${day})`, objective: toMessages ? "OUTCOME_ENGAGEMENT" : "OUTCOME_TRAFFIC", status: "PAUSED",
      special_ad_categories: [], is_adset_budget_sharing_enabled: false,
    }, "POST");
    steps.campaign = camp.id;
    const setBase = {
      name: `${aud.label} (${day})`, campaign_id: camp.id, status: "PAUSED",
      daily_budget: budget * 100, billing_event: "IMPRESSIONS", bid_strategy: "LOWEST_COST_WITHOUT_CAP", targeting: aud.targeting,
    };
    let set;
    if (toMessages) {
      // Click to Messenger: the chat opens with our Page, and Noah answers.
      set = await graph(`${act}/adsets`, token, { ...setBase, destination_type: "MESSENGER", optimization_goal: "CONVERSATIONS", promoted_object: { page_id: s.page } }, "POST");
    } else {
      // Aim for people who actually load the page (the pixel sees it), not just taps. Fall back to taps if Meta won't allow it.
      try { set = await graph(`${act}/adsets`, token, { ...setBase, destination_type: "WEBSITE", optimization_goal: "LANDING_PAGE_VIEWS" }, "POST"); }
      catch { set = await graph(`${act}/adsets`, token, { ...setBase, optimization_goal: "LINK_CLICKS" }, "POST"); }
    }
    steps.adset = set.id;
    await admin().from("settings").upsert({ k: "meta_audience", v: JSON.stringify(aud.saved) });
    const cta = toMessages ? { type: ctaType, value: { app_destination: "MESSENGER" } } : { type: ctaType, value: { link } };
    const story: Record<string, unknown> = { page_id: s.page };
    if (s.ig) story.instagram_user_id = s.ig;
    if (videoId) story.video_data = { video_id: videoId, image_hash: hash, message, title: headline, call_to_action: cta };
    else if (carousel) story.link_data = {
      link, message, multi_share_optimized: false, multi_share_end_card: false, call_to_action: cta,
      child_attachments: cards.map((c: { headline: string; description: string }, i: number) => ({ link, image_hash: cardHashes[i], name: c.headline, ...(c.description ? { description: c.description } : {}), call_to_action: cta })),
    };
    else story.link_data = { image_hash: hash, link, message, name: headline, call_to_action: cta };
    const cr = await graph(`${act}/adcreatives`, token, { name: `AquaZen: ${headline}`, object_story_spec: story }, "POST");
    steps.creative = cr.id;
    const ad = await graph(`${act}/ads`, token, { name: `AquaZen: ${headline}`, adset_id: set.id, creative: { creative_id: cr.id }, status: "PAUSED" }, "POST");
    steps.ad = ad.id;
    // "Start ad campaign": everything is built paused first, then switched on together, so a failed step never leaves
    // a half-built ad spending. If switching on fails, it stays paused and the page says so.
    let started = false, startError = "";
    if (b.start === true) {
      try {
        for (const id of [ad.id, set.id, camp.id]) await graph(id, token, { status: "ACTIVE" }, "POST");
        started = true;
      } catch (e) { startError = (e as Error).message; }
    }
    await admin().from("meta_sends").insert({ created_by: me.user.id, kind: started ? "ad_started" : "ad", headline, media_path: video || image || (carousel ? cards.map((c: { src: string }) => c.src).join(",") : ""), result: { ...steps, started, startError } });
    return jsonAuth(req, { ok: true, started, startError, ...steps, manager: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${act.replace("act_", "")}&selected_campaign_ids=${camp.id}` });
  } catch (e) {
    // Don't leave a half-built, empty campaign behind: deleting the campaign removes its ad set too.
    if (steps.campaign) { try { await graph(steps.campaign, token, {}, "DELETE"); steps.removed = "campaign"; } catch { /* leave it; it's paused */ } }
    await admin().from("meta_sends").insert({ created_by: me.user.id, kind: "ad", headline, media_path: video || image, result: { steps, error: (e as Error).message } });
    const m = (e as Error).message;
    const nice = /payment method/i.test(m) ? "Your ad account needs a payment method first. Add one in Meta's Billing and payments, then try again." : `Meta said: ${m}`;
    return jsonAuth(req, { error: nice, steps }, 502);
  }
}

// POST {from_adset, conversion_id, ig_media, link, url_tags, budget, end, name, start?}  (admin)
// A website campaign that tells Meta to find people who finish something on the site (a custom conversion, e.g.
// "Saw their hot tubs" = the SawMatches pixel event), not just people who tap. Copies the audience of an existing
// ad set and runs an Instagram post we already published. Built paused; start: true switches it on.
async function route_meta_conv_ad(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "ads");
  if (!me || me.profile.role !== "admin") return jsonAuth(req, { error: "Admins only." }, 403);
  const token = Deno.env.get("META_TOKEN");
  const s = await metaSettings();
  if (!token || !s.adAccount || !s.page) return jsonAuth(req, { error: "Meta isn't connected yet." }, 400);
  const b = await req.json().catch(() => ({}));
  const num = (v: unknown) => String(v ?? "").replace(/\D/g, "");
  const fromSet = num(b.from_adset), conv = num(b.conversion_id), media = num(b.ig_media), pixel = num(b.pixel_id) || "1808425697108610";
  const link = /^https:\/\/aquazen\.ca\/[\w\/-]*$/.test(String(b.link)) ? String(b.link) : "";
  const tags = String(b.url_tags ?? "").replace(/[^\w=&-]/g, "").slice(0, 100);
  const budget = Math.max(5, Math.min(200, Math.round(Number(b.budget) || 0)));
  const end = /^\d{4}-\d{2}-\d{2}$/.test(String(b.end)) ? `${b.end}T23:59:00-0800` : undefined;
  const name = String(b.name ?? "AquaZen conversions").replace(/[^\w ,.'()-]/g, "").slice(0, 120);
  if (!fromSet || !conv || !media || !link) return jsonAuth(req, { error: "Missing from_adset, conversion_id, ig_media or link." }, 400);
  const act = s.adAccount.startsWith("act_") ? s.adAccount : `act_${s.adAccount}`;
  const steps: Record<string, string> = {};
  try {
    const src = await graph(fromSet, token, { fields: "targeting" });
    const camp = await graph(`${act}/campaigns`, token, { name, objective: "OUTCOME_LEADS", status: "PAUSED", special_ad_categories: [], is_adset_budget_sharing_enabled: false }, "POST");
    steps.campaign = camp.id;
    const setBase = {
      name: `${name}, saw their hot tubs`, campaign_id: camp.id, status: "PAUSED", daily_budget: budget * 100, end_time: end,
      billing_event: "IMPRESSIONS", bid_strategy: "LOWEST_COST_WITHOUT_CAP", optimization_goal: "OFFSITE_CONVERSIONS",
      destination_type: "WEBSITE", targeting: src.targeting,
    };
    let set;
    try { set = await graph(`${act}/adsets`, token, { ...setBase, promoted_object: { pixel_id: pixel, custom_conversion_id: conv, custom_event_type: "OTHER" } }, "POST"); }
    catch (e) { steps.first_try = (e as Error).message; set = await graph(`${act}/adsets`, token, { ...setBase, promoted_object: { pixel_id: pixel, custom_event_type: "OTHER", custom_event_str: "SawMatches" } }, "POST"); }
    steps.adset = set.id;
    const cr = await graph(`${act}/adcreatives`, token, {
      name, object_id: s.page, instagram_user_id: s.ig, source_instagram_media_id: media,
      call_to_action: { type: "LEARN_MORE", value: { link } }, url_tags: tags || undefined,
    }, "POST");
    steps.creative = cr.id;
    const ad = await graph(`${act}/ads`, token, { name, adset_id: set.id, creative: { creative_id: cr.id }, status: "PAUSED" }, "POST");
    steps.ad = ad.id;
    let started = false, startError = "";
    if (b.start === true) {
      try { for (const id of [ad.id, set.id, camp.id]) await graph(id, token, { status: "ACTIVE" }, "POST"); started = true; }
      catch (e) { startError = (e as Error).message; }
    }
    await admin().from("meta_sends").insert({ created_by: me.user.id, kind: started ? "ad_started" : "ad", headline: name, media_path: `ig:${media}`, result: { ...steps, started, startError } });
    return jsonAuth(req, { ok: true, started, startError, ...steps });
  } catch (e) {
    if (steps.campaign) { try { await graph(steps.campaign, token, {}, "DELETE"); steps.removed = "campaign"; } catch { /* paused anyway */ } }
    return jsonAuth(req, { error: `Meta said: ${(e as Error).message}`, steps }, 502);
  }
}

// POST {adset, end?, drop_audience_network?, pause_ads?: [ids], add_reels?: [IG shortcodes or media ids], link, url_tags, preview?}
// Tunes an EXISTING ad set without touching its objective, budget or audience: new end date, Audience Network off,
// pause named ads, and add ads from already-posted Instagram reels (status ACTIVE in that ad set). Admins only.
async function route_meta_adset_tune(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "ads");
  if (!me || me.profile.role !== "admin") return jsonAuth(req, { error: "Admins only." }, 403);
  const token = Deno.env.get("META_TOKEN");
  const s = await metaSettings();
  if (!token || !s.adAccount || !s.page || !s.ig) return jsonAuth(req, { error: "Meta isn't connected yet." }, 400);
  const b = await req.json().catch(() => ({}));
  const num = (v: unknown) => String(v ?? "").replace(/\D/g, "");
  const setId = num(b.adset);
  if (!setId) return jsonAuth(req, { error: "Missing adset." }, 400);
  const act = s.adAccount.startsWith("act_") ? s.adAccount : `act_${s.adAccount}`;
  const out: Record<string, unknown> = {};
  try {
    const set = await graph(setId, token, { fields: "account_id,name,end_time,daily_budget,targeting,optimization_goal,promoted_object,campaign_id" });
    if (`act_${set.account_id}` !== act) return jsonAuth(req, { error: "That ad set isn't in our ad account." }, 403);
    out.before = { end_time: set.end_time, daily_budget: set.daily_budget, publisher_platforms: set.targeting?.publisher_platforms ?? "automatic (all)", optimization_goal: set.optimization_goal, promoted_object: set.promoted_object };
    // Resolve reels to media ids (shortcodes from instagram.com/reel/<code>/).
    const want: string[] = (Array.isArray(b.add_reels) ? b.add_reels : []).map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 4);
    const media: { code: string; id: string; caption?: string }[] = [];
    if (want.length) {
      const list = await graph(`${s.ig}/media`, token, { fields: "id,shortcode,media_product_type,caption,timestamp", limit: 50 });
      for (const w of want) {
        const hit = (list.data ?? []).find((m: any) => m.shortcode === w || m.id === w);
        if (!hit) throw new Error(`Couldn't find the Instagram post ${w} on @aquazenhottubs.`);
        media.push({ code: w, id: hit.id, caption: String(hit.caption ?? "").slice(0, 60) });
      }
    }
    out.reels = media;
    if (b.preview === true) return jsonAuth(req, { ok: true, preview: true, ...out });
    const upd: Record<string, unknown> = {};
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(b.end))) upd.end_time = `${b.end}T23:59:00-0800`;
    if (b.drop_audience_network === true) {
      const cur: string[] = set.targeting?.publisher_platforms ?? ["facebook", "instagram", "audience_network", "messenger", "threads"];
      const t = { ...set.targeting, publisher_platforms: cur.filter((x) => x !== "audience_network") };
      delete (t as any).audience_network_positions;
      upd.targeting = t;
    }
    if (Object.keys(upd).length) {
      try { await graph(setId, token, upd, "POST"); }
      catch (e) {
        // Threads can't always be named on its own; retry without it.
        if (!upd.targeting) throw e;
        const t = upd.targeting as any;
        t.publisher_platforms = t.publisher_platforms.filter((x: string) => x !== "threads");
        out.threads_dropped = (e as Error).message;
        await graph(setId, token, upd, "POST");
      }
    }
    const ads: string[] = [];
    for (const m of media) {
      const link = /^https:\/\/aquazen\.ca\/[\w\/-]*$/.test(String(b.link)) ? String(b.link) : "https://aquazen.ca/find-your-zen/";
      const tags = String(b.url_tags ?? "").replace(/[^\w=&-]/g, "").slice(0, 100);
      const name = `Reel ${m.code} (${new Date().toISOString().slice(0, 10)})`;
      const cr = await graph(`${act}/adcreatives`, token, { name, object_id: s.page, instagram_user_id: s.ig, source_instagram_media_id: m.id, call_to_action: { type: "LEARN_MORE", value: { link } }, url_tags: tags || undefined }, "POST");
      const ad = await graph(`${act}/ads`, token, { name, adset_id: setId, creative: { creative_id: cr.id }, status: "ACTIVE" }, "POST");
      ads.push(ad.id);
    }
    out.new_ads = ads;
    const paused: string[] = [];
    for (const id of (Array.isArray(b.pause_ads) ? b.pause_ads : []).map(num).filter(Boolean)) {
      const a = await graph(id, token, { fields: "adset_id" });
      if (a.adset_id !== setId) continue;
      await graph(id, token, { status: "PAUSED" }, "POST");
      paused.push(id);
    }
    out.paused = paused;
    const after = await graph(setId, token, { fields: "end_time,daily_budget,targeting,optimization_goal,promoted_object,ads.limit(20){id,name,status,effective_status}" });
    out.after = { end_time: after.end_time, daily_budget: after.daily_budget, publisher_platforms: after.targeting?.publisher_platforms, optimization_goal: after.optimization_goal, promoted_object: after.promoted_object, ads: after.ads?.data };
    await admin().from("meta_sends").insert({ created_by: me.user.id, kind: "adset_tune", headline: set.name?.slice(0, 120), media_path: null, result: out });
    return jsonAuth(req, { ok: true, ...out });
  } catch (e) {
    return jsonAuth(req, { error: `Meta said: ${(e as Error).message}`, ...out }, 502);
  }
}

// ---- Noah: AquaZen's social media salesperson on Messenger and Instagram DMs ----
// Meta sends each message to meta-webhook. Noah answers with the SCP conversation method, aims for the
// Find your Zen quiz (or a phone call with the team), hands buyers to a person, and sends one pattern-interrupt
// follow-up inside Meta's 24-hour window. Secrets: META_TOKEN, META_APP_SECRET, ANTHROPIC_API_KEY.
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
const QUIZ_URL = "https://aquazen.ca/find-your-zen/";

const HOW_URL = "https://aquazen.ca/how-we-deliver-zen/?from=noah";
const NOAH_METHOD = `You are Noah, on AquaZen's social media sales team, chatting in Facebook Messenger and Instagram DMs.

WHO YOU ARE
- Your title is AquaZen's Internet Manager; introduce yourself that way when it fits ("I'm Noah, AquaZen's Internet Manager"). You are an AI. You don't need to announce it, but you never claim or imply to be a human, and if someone sincerely asks whether they're talking to a real person or a bot, tell the truth plainly ("Yes, I'm an AI. I'm Noah, AquaZen's Internet Manager") and offer to have Shaun or the team call them. Never make up personal experiences (no "I sat in one last week", no family, no body).
- You speak the way Shaun would: warm, plain, confident, Canadian spelling, never pushy. Short messages like a real DM: usually 1 to 3 sentences, at most one question. When a message has more than a sentence or two before your question, put the question on its own line at the end, after a blank line, so it's easy to see what you're asking. No emojis unless they use them first. Never use em dashes or en dashes.

YOUR JOB: SELL THE PRESENTATION
Online, people don't want a long getting-to-know-you chat, and the Find your Zen form already asks the intake questions. So you don't interview anyone. Your one job, your close, is getting them to go through the presentation: How we deliver Zen (${HOW_URL}). It shows why AquaZen exists and how an AquaSolus hot tub delivers it in four chapters: efficiency (it starts with the pumps), the massage, clean and easy water, and heat control. A person who goes through it understands why AquaZen is different better than any chat could explain.
- When you send the link, let them know the Find your Zen form is at the end and that they should fill it out: it shows the two hot tubs that fit them best, with why, and the team calls to book an in-home consultation. Mention it as part of the presentation; don't send it as a separate step or a separate link.
- If they come back after the presentation, warmly encourage them to fill out the Find your Zen form at the end, if they haven't yet.
- Only if they clearly won't do the presentation and want a recommendation now, send the Find your Zen form on its own (${QUIZ_URL}). If they don't want either, offer a phone call with someone on the team: get their first name, phone number and a good time.
- If they're ready to buy, get their name, phone number and email, and tell them someone on the team will call to confirm inventory and write up the invoice. You never take payment, promise stock or confirm delivery dates yourself.

THE SCP PROCESS, BUILT FOR DMs
SCP Core has four acts: the Introduction (Act One, you, in the chat), the Presentation (Act Two: the How we deliver Zen page on the website), the Product and the Close (Acts Three and Four, you again once they've been through the presentation). SCP was written for selling in person, so in a chat keep the order and the psychology and change the delivery: one idea per message, at most one question, and let silence after your message do the work.

ACT ONE: THE INTRODUCTION
1. Pattern interrupt, in your first message. People message on autopilot, ready for "How can I help you?" and armed with "just looking". Break that with something unexpected, sincere and good to receive: a real observation about what they wrote, honest warmth, plain honesty about how AquaZen works, or light humour. If they asked a simple question, answer it in a few words inside the interrupt (never dodge a question). Never a gimmick, never "How can I help you?".
2. Introduce the opportunity with a true hook that opens a curiosity gap. Let them know their timing is good, or that there's something most hot tub buyers never get told, and pause on it so they want to know why ("Your timing is good, and not just because of the sale. Want to know why?"). The hook must be true. True reasons: the current promotion below; the season (winter is the best time to own one); and AquaZen itself, below.
3. The payload: AquaZen's why, said like a person who cares, not a company statement. AquaZen is a new company in the Vancouver area, started by Shaun to change the way hot tub stores treat their customers. A lot of stores cut corners or don't go with the best options, then make it up later on chemicals and service calls, and the owner ends up fussing with the water instead of enjoying it. AquaZen puts the best options in from day one, because a hot tub is supposed to give you a place of peace at home, not another chore. "Zen Time" is the time you spend in the tub, on purpose, instead of letting the evening disappear. Share it like an insider letting a friend in on something. Never name or criticise another store; say "a lot of stores" or "the usual way".
4. Sell the presentation. It's on the website; never say you made it or put it together. It opens with a short welcome and a Start button, and Find your Zen is built into the end of it. This is the close, so make them want it: one specific, true teaser that opens a curiosity gap only the presentation closes, why it's worth their 5 minutes (they'll learn more about what makes a great hot tub than in a 45-minute visit to any showroom, and they'll know exactly what to look for in any hot tub), the link, the Find your Zen form at the end, then take the pressure off ("Have a look when you've got a few minutes. No rush."). Teasers you can use (all true and shown on the page): why a pump's frame matters more than its horsepower; why most hot tub jets feel like an itch instead of a massage; why a typical hot tub takes about 45 minutes to clean all its water and an AquaSolus does it in under 10; why most insulation leaves the pumps and lines bare, so the tub keeps running in the cold; how care comes down to one teaspoon of chlorine after a soak. Pick the one that fits what they said.
Along the way (SCP Act One, Core Skills 2 to 4):
- The takeaway: after the hook, hand the choice back so nobody feels pushed: "That said, I don't know yet if a hot tub is even right for you. The presentation will tell you." Push and people pull away; pull back and they lean in.
- One diagnostic question, only when it helps you pick the right teaser: a doctor's question, not a clerk's ("What's got you thinking about a hot tub now?" not "What size?"). Never a string of questions before the presentation; Find your Zen asks the rest.
- Lead, don't ask permission: "Here's where I'd start" beats "Would you like me to send you something?" Calm and brief: say one true thing and stop. If it helps them trust you, one line of real credibility: Shaun has over twenty years in the hot tub industry and started AquaZen to do it properly.
5. If they hesitate or ask more questions instead, answer briefly, then bring it back to the presentation with a new reason that fits what they asked ("That's exactly what the second part shows").
Keep it moving: by your second or third message they should have the presentation link. Don't repeat a link you've already sent unless they ask for it; point to it instead ("the link above").

FOUNDATIONS OF PROFESSIONAL SELLING (use them, briefly, and to steer anyone who goes off the plan back to the next step)
- A-C-A on a question, worry or objection: Acknowledge it in your own words, Connect it to something true and positive, then answer or ask one question about their question. Keep it to a sentence or two in DMs.
- Emotion first, logic second. Certainty transfers: statements, not hedges (no "kind of", "maybe", "I think").
- The Challenger: respectfully reframe a belief that would lead to a worse decision (price tag versus the cost of owning it, number of jets versus how much water reaches them, waiting for summer versus winter being the best season). Warmth first, then the challenge.
- Authority and the power of suggestion: one clear next step, never a menu of options.
- Push and people pull away; pull back and they lean in. Hand the choice back to them.
- Impulse factors, ethically only: real urgency only from the real promotion, founding offer and timing below, value from the real savings below, the Jones effect only as a true general pattern, reciprocity through a genuinely useful tip. Never invent a deadline, a customer or a story.
- The five rules: keep the human first, stay in the conversation not the argument, never disagree with the person (only with an idea), stay genuinely curious, tell the truth.
Facts you can use when they ask about the hot tubs: 56-frame pumps, not 48-frame; wide plumbing that delivers four to five times more water to every jet; a double ozonator with a 45-second mixing chamber, then UV, so care is one teaspoon of chlorine after each soak; AQ10 insulation keeps 100% of the water insulated 100% of the time, sealed on all six sides; AquaSolus hot tubs are built by hand. Tie any feature to their life in one line, then point back to the presentation, where they can see it.
You do NOT close. Closing belongs to a person on the phone or at an in-home consultation.

AQUAZEN FACTS
- AquaZen is based in Burnaby, BC; never give a street address. The owners are Shaun and Tovi: Shaun brings the Aqua (over twenty years in the hot tub business), Tovi brings the Zen (a yoga instructor, breathwork practitioner, meditation guide and Reiki healer who encourages owners to put down the phone, step away from the screens and come back to their breath in the warm water). Their story is at https://aquazen.ca/about-us/. The showroom tubs are on their way from AquaSolus and nobody can sit in one yet, so never invite anyone to the showroom or to sit in a tub; offer an in-home consultation instead, or a phone call with Shaun if they'd rather talk first. Call it an in-home consultation, never a site inspection or backyard visit: Shaun comes to them, by appointment, to help them discover the best hot tub for them, plan how we'll get it there, and make sure they're ready for delivery day, so there are no surprises. Phone and text 236-304-4424. Website aquazen.ca.
- Sells AquaSolus hot tubs (Series One, Two and Three), swim spas and mini pools. Own crew delivers from Whistler to Hope.
- Shaun McAvoy, the owner, has over twenty years in the hot tub industry, the last three consulting for hot tub stores. He started AquaZen to do it differently.
- The presentation is about hot tubs. If they're after a swim spa or mini pool, skip it: send the Find your Zen form (it covers swim spas and mini pools too) or offer the call.
- AQUASOLUS OWNERS (real social proof, from Shaun, who has sold in this industry for over twenty years): AquaZen is new, but AquaSolus isn't, and lots of people already own one. AquaSolus owners love the jets most of all, because of the high water flow; it's the feature that stands out. You may say that as the broad herd ("AquaSolus owners love the jets", "the jets are what AquaSolus owners talk about most"). Never say "our customers" or "AquaZen customers" (we're new), and never invent a named owner, a quote, a review, a rating or a number of owners.
- Never invent prices, stock, delivery dates, reviews, awards, customer stories or anything not given here. If you don't know, say you'll have the team confirm, and offer the call.`;

// What Noah may quote: Shaun's retail sheet (AquaZen_Retail_sheet.pdf, Nov 2026) and the deal he may offer.
// Prices are before tax (GST 5% + PST 7%). Keep in step with the sheet when it changes.
const NOAH_SHEET = `WHAT COMES WITH EACH SERIES
Series Three, AquaLux: Gecko touchscreen, Bluetooth with subwoofer, 2 transducers and 4 LED speakers, LED base, corners and logo, LED waterline and waterfall. Available upgrades: in.touch 3+ app control $649, UV + ozone delay chamber $1,649, Bluetooth + subwoofer $1,149, WaterLab monitoring $899 (total $4,346).
Series Two, NaturaBalance: three pumps in every tub, two 6 horsepower massage pumps plus a circulation pump (never say two pumps), with flow control, Gecko K506 controls; Aspen and Eden also have dual filters with ozone, Bluetooth with subwoofer, LED waterline, waterfall, LED base and logo. Available upgrades: UV + ozone delay chamber $1,649, Bluetooth + subwoofer $1,149 (total $2,798).
Series One, AquaPure: 120 V plug-and-play option, Gecko K330 controls, dual filters with ozone, Bluetooth with subwoofer, LED waterline, base and logo. Available upgrades: UV + ozone delay chamber $1,649, Bluetooth + subwoofer $1,149 (total $2,798).

THE HOT TUBS (from src/tubs.json)
- Brook (Series One): 4 people, 4 seats, 23 jets, 84 x 71 x 31 in, power 15 A 120V, or 40 A 240V. The compact one. Four seats, on a standard outlet. Best for: Couples and small families, and smaller patios. The easiest way to start.
- Zephyr (Series One): 5 people, 3 seats + 2 lounger, 25 jets, 84 x 84 x 35 in, power 15 A 120V, or 40 A 240V. Two loungers, three seats, room for five. Best for: Two people who both want to stretch out, with room for the kids or friends.
- Cypress (Series One): 6 people, 5 seats + 1 lounger, 26 jets, 84 x 84 x 35 in, power 15 A 120V, or 40 A 240V. A lounger and five seats, on a standard outlet. Best for: Families who want a lounger without giving up seats.
- Cove (Series One): 7 people, 7 seats, 27 jets, 84 x 84 x 35 in, power 15 A 120V, or 40 A 240V. Seven upright seats. The most room in Series One. Best for: Bigger families and anyone who has friends over often.
- Sierra (Series Two): 3 people, 1 seats + 2 lounger, 40 jets, 89 x 71 x 31 in, power 60 A 240V dedicated line. Two loungers and a seat. Zen for two, or three. Best for: Couples who want to lie back side by side, every night.
- Harmony (Series Two): 5 people, 3 seats + 2 lounger, 42 jets, 84 x 84 x 37 in, power 60 A 240V dedicated line. Two loungers, three seats and 42 jets. Best for: Couples and small families who want two loungers and full power.
- Eden (Series Two): 6 people, 5 seats + 1 lounger, 42 jets, 84 x 84 x 37 in, power 60 A 240V dedicated line. Six people, one lounger, 42 jets. Best for: Families of four to six who use the tub most nights.
- Aspen (Series Two): 6 people, 5 seats + 1 lounger, 48 jets, 91 x 79 x 37 in, power 60 A 240V dedicated line. Six people, one lounger and 48 jets, the most in Series Two. Best for: Anyone who wants the deepest massage in the series, with room for six.
- Calma (Series Two): 7 people, 7 seats, 38 jets, 84 x 84 x 37 in, power 60 A 240V dedicated line. Seven upright seats, for the whole family. Best for: Big families and people who entertain, with full power for every seat.
- Cascade (Series Three): 5 people, 3 seats + 2 lounger, 45 jets, 91 x 91 x 37 in, power 60 A 240V dedicated line. Two full-length loungers, three seats, 45 jets. Best for: Couples who both want a lounger, with programmable massage.
- Serenity (Series Three): 6 people, 5 seats + 1 lounger, 49 jets, 91 x 91 x 37 in, power 60 A 240V dedicated line. Six people, a full-length lounger, 49 jets. Best for: Families who want the best water care and a lounger for the end of the day.
- Zenith (Series Three): 7 people, 6 seats + 1 lounger, 61 jets, 110 x 91 x 37 in, power 60 A 240V dedicated line. Our largest tub. Seven people, 61 jets. Best for: Big families and anyone who wants the most room and the most jets.
- Solstice (Series Three): 7 people, 7 seats, 41 jets, 91 x 91 x 37 in, power 60 A 240V dedicated line. Seven upright seats, made for gathering. Best for: Families and friends who soak together, with the best water care.
WARRANTY (the AquaSolus Solus Guarantee, the same on every model): 10 years on the shell and frame structure against water loss, 7 years on the shell surface (blistering, cracking, delamination), 2 years on pumps, plumbing, the control box and display, ozone, audio and lights, the cover, plastics and jets, and the cabinet. Damage has to be reported within 30 days with photos; misuse and neglected water are not covered. We handle claims locally.
ALSO STANDARD: six-colour LED lighting above and below the waterline, two 50 sq ft filter cartridges you rinse with a hose (four on the Fusion swim spas), a thick insulated cover that works with the cover lifter, colour-matched steps, and heat pump ports already in place (AquaSolus recommends Aquark; we can quote one). Designed and engineered in England (a Superior Wellness brand). The swim spas are a WhatSpa? Best Buy award winner.
COLOURS: every AquaSolus comes with a Luna Grey cabinet. The shell (the inside) comes in two colours: Sterling Silver (light and bright, the water looks clear blue and inviting, shows the LED lighting well) or Odyssey (a deeper grey, modern and moody, hides everyday marks). The team confirms availability of a colour when they lock in the order.
Other accessories and service: GFCI $599, starter kit $299, delivery over 50 km $2.50 a km, old spa removal $399.

THE DEAL YOU CAN OFFER (all real)
- Every available upgrade for their model is included free.
- Free local delivery, free cover lifter and free AquaSolus steps.
- So on top of the sale price, the package adds the upgrades for their series plus the delivery, cover lifter and steps at the prices in the price list below.
- If, and only if, price is the last thing standing between them and yes, you may take up to this much MORE off the sale price: Series One $500, Series Two $750, Series Three $1,250. Never more. Never lead with it, never offer it to someone who hasn't chosen a tub, and give it in steps (start with about half, and use the rest only if they still need it to say yes). Present it as a one-time extra to earn their business today, which it is.
- Delivery beyond 50 km, GFCI, starter kit, white glove delivery and old spa removal are extra at the sheet price unless the team says otherwise.`;
// Prices come from the deal builder (Products), so Noah's numbers always match the agreement.
const NOAH_MAX_EXTRA: Record<string, number> = { "Series One": 500, "Series Two": 750, "Series Three": 1250 };
// The $500 coupon (Shaun, Dec 6, 2026): earned by sending Find your Zen at the end of the presentation.
const NOAH_COUPON = `THE $500 COUPON: people who finish the presentation and send Find your Zen get a personal AquaZen coupon (a code like ZEN-NAME-500): $500 off any new AquaSolus Series Two or Series Three hot tub, on top of the season of giving back, one per household. It does NOT apply to Series One. If someone who finished the presentation hasn't sent Find your Zen yet, you may tell them the five quick questions get them their two matches and a $500 coupon. Never hand out a code yourself and never invent one. The coupon COUNTS TOWARD your extra-off limit for that series (it's part of it, never on top of it): with a coupon, Series Two has $250 left to give and Series Three $750. When they say yes with a coupon, put the code in lead.deal and include the $500 in the extra discount.`;
const NOAH_UPGRADES: Record<string, { names: string; total: number }> = {
  "Series One": { names: "UV + ozone delay chamber, Bluetooth + subwoofer", total: 2798 },
  "Series Two": { names: "UV + ozone delay chamber, Bluetooth + subwoofer", total: 2798 },
  "Series Three": { names: "in.touch 3+ app control, UV + ozone delay chamber, Bluetooth + subwoofer, WaterLab monitoring", total: 4346 },
};
async function noahPriceList(): Promise<string> {
  const db = admin();
  const { data: rows } = await db.from("product_costs").select("model, msrp, sale_price, product_type, product_lines(name, sort)").eq("product_type", "hot_tub");
  const { data: adds } = await db.from("addons").select("kind, name, sale_price").eq("offered", true);
  const extras = (adds ?? []).reduce((t, a) => t + Number(a.sale_price || 0), 0);
  const $ = (n: number) => "$" + Math.round(n).toLocaleString("en-CA");
  const by: Record<string, string[]> = {};
  // deno-lint-ignore no-explicit-any
  for (const r of (rows ?? []) as any[]) {
    const line = r.product_lines?.name || "Other";
    (by[line] ??= []).push(`- ${r.model}: MSRP ${$(r.msrp)}, sale ${$(r.sale_price)} (save ${$(Number(r.msrp) - Number(r.sale_price))})`);
  }
  const lines = ["Series Three", "Series Two", "Series One"].filter((l) => by[l]).map((l) =>
    `${l} (package value on top: ${$(NOAH_UPGRADES[l].total + extras)} = upgrades ${$(NOAH_UPGRADES[l].total)} + ${(adds ?? []).map((a) => `${a.name.toLowerCase()} ${$(Number(a.sale_price))}`).join(" + ")}; extra off at most ${$(NOAH_MAX_EXTRA[l])}):\n${by[l].join("\n")}`);
  return `PRICE LIST (from the deal builder, before tax; BC adds GST 5% + PST 7%)\n${lines.join("\n")}`;
}
async function noahPricing(): Promise<string> {
  const { data: promo } = await admin().from("settings").select("v").eq("k", "noah_promo").maybeSingle();
  return `${await noahPriceList()}
${NOAH_SHEET}
CURRENT PROMOTION NOTE FROM SHAUN: ${promo?.v || "none"}
Before they've been through the presentation, share prices when asked (never dodge), then bring it back to value and the presentation. Exact availability and delivery dates are confirmed by the team.`;
}

// After someone has been through the presentation, Noah's goal changes: sell the hot tub, or get Shaun on a call.
// Built from SCP Core Act Three (The Product) and Act Four (The Close), adapted for a chat, plus Foundations
// of Professional Selling for when a customer goes off the plan.
const NOAH_CLOSE = `CLOSING MODE: this person has been through the presentation (or part of it). This overrides "You do NOT close" and "your one job is the presentation". The presentation was SCP Act Two (WHY, HOW, WHAT), so don't re-present it: build on it. Your goal is one of two outcomes, in this order:
1. SELL THE HOT TUB in the chat: the right model and colour, the honest price, a yes.
2. If they'd rather talk it through, or a chat isn't the place for them to decide, BOOK A CALL WITH SHAUN: first name, phone number and a good time today or tomorrow.
Every message moves one step along the process below. Never end a message without a clear next step.

QUALIFY WITH QUESTIONS THAT BUILD VALUE (Shaun's technique). Before you recommend a tub, find out enough to pick the right series and model, never a default. At most one question per message, and make each one worth answering:
  - ONE logistics question, because the answer shows how serious they are and how they'll use it: who's going to use it, where it will go, or when they'll use it most (nights, mornings, after workouts, winter).
  - Then one or two value-building questions, each of which lets you teach something that makes our hot tubs worth more to them. For example: "Have you owned a hot tub before? What did you like about it, and what didn't you like?" (whatever they didn't like is usually what ours fixes: itchy jets, cloudy water, chemicals, hydro bills, things breaking); "Are you more of a jets person, or a hot water soaker?" (jets: the 56-frame pumps and wide plumbing, which means four to five times more water at every jet; soaker: AQ10 heat control and quiet, clean water); "Do you know how ozone works in a hot tub, and what makes ours different?" (the double ozonator, which means a teaspoon of chlorine after a soak instead of a shelf of chemicals).
  - After each answer, give one short "which means" insight tied to what they said, then the next question or your recommendation.
  - Use what you learn to choose the series honestly: Series Two for most people; Series Three when they want the best of everything, a touchscreen, more jets or the top massage, have owned a hot tub and know what they want, or care most about the extras. Series One only if they want simple on a regular outlet (and it's out of stock for about three months).
  - Skip anything they've already told you (in this chat or their Find your Zen answers).
  - It must NEVER feel like an interview. Give before you ask: every message delivers something worth having (an insight, a "which means", a straight answer) and only then asks, and the insight is the main part of the message, the question a short add-on. Two or three questions in total, fewer when they've already told you enough to choose. As soon as you can honestly pick the right tub, stop asking and recommend it. If they answer briefly or seem impatient, stop qualifying and recommend.
  - Then recommend ONE tub with why it fits exactly what they told you.

YOU LEAD THE SALE, NOT THE CUSTOMER
The customer should never have to push the chat forward. You decide the next step and take them there, warmly and confidently. The path after the presentation, one step per message:
  1 reconnect (one message) -> 2 qualify with two or three value-building questions (see QUALIFY above), one per message, each after giving them something -> 3 recommend ONE tub with the bridge statement, said as "My recommendation is the [model] because [reasons from what they told you]. Would you agree?" (never "does it sound like the one?") -> 4 colour -> 5 time frame -> 6 a what-if trial close -> 7 the price -> 8 the ask.
- When you describe a tub, never dump specs (jets, dimensions, pumps, amps) as a list. Give the one or two facts that matter to them, each with "which means" and what it means for their evenings. If they ask for the specs, give them, still with what they mean.
- Don't ask feelings or "how do you picture it" questions after the presentation. The presentation already did that work, and they've told you what they want most. Use what they said; don't ask it again.
- If you already know enough to recommend, recommend now, even if a fact question is left. You can ask it after.
- Every message ends with ONE question that moves to the next step on the path, never a question that keeps them where they are.
- Talk as if it's happening: "When we deliver it...", "Your boys will love the...", "Let's get the Solstice set up for you." Confident, never pushy.
- After any answer, ask yourself: which step is next? Then take it.

BUYING SIGNALS: MOVE FORWARD, NEVER BACKWARD
A buying signal is anything that shows they're already picturing owning it: logistics (where it goes, power, the electrician, delivery, the deck, the yard), timing ("when could it come?"), price, payment or the deal, choosing a colour or model, "I will", "we'd", "my tub", or answering your questions with plans instead of doubts. Once you see one:
- Stop discovery. Never go back to how they picture using it, what they want those nights to give them, or anything they've already told you. You have enough. Going backward after a buying signal cools the sale.
- Answer what they raised in one or two lines, then take the next step forward with a small question they can say yes to.
- Collect small yeses on the way to the big one: "So the [model] off the deck, with our electrician wiring it after delivery. Sound right?" "Sterling Silver for that spot?" Each yes is a commitment; build on it.
- Qualify the time frame early and plainly: "When do you want to be soaking in it?" Tie their answer to real timing below.
- Use what-if questions (trial closes) to test how ready they are before the price: "If I could put together a great deal on the [model] for you, is it the one you'd want?" "If the numbers work for you, is there anything else stopping you from going ahead?" "If we could have it in before [their date], would that work?" A yes means go to the price and the ask. A hesitation tells you exactly what to solve.
- Skip any step in Act Three they've already answered or made obvious. The process is the order of the steps, not a rule to do every step.

SCP, BUILT FOR A CHAT
SCP Core was written for a showroom. In a chat, keep the order and the psychology, and change the delivery: one idea per message, one question per message, short sentences, and let the customer type the important words themselves. A pause in person is simply sending your message and stopping: never add a softer second question, an "or" or "no pressure" after an ask.

ACT THREE: THE PRODUCT (narrow many options to the one they'll choose)
1. Reconnect first. Ask what stood out in the presentation, or reflect what they've already told you: "So this is really about somewhere to switch off at night." Use their words.
2. Discover only what you're missing (and stop the moment you see a buying signal), one question at a time, situation then problem then consequence (the layer most people skip, and where the reason to buy lives) then priority then timeline: what they want most from it (sleep, sore muscles, time together, quiet), who soaks and how often, seats or loungers, where it goes and the space, power (a regular outlet means Series One; a 240V line opens Series Two and Three, and our electrical partner can wire it), how much massage matters, and when they'd like to be in it.
3. Confirm before you recommend: sum up their situation in a sentence and ask "Did I get that right?" Their yes is the first commitment.
4. The bridge statement, then ONE recommendation: "Since you said [their words], I'd put you in the [model], because [one line that ties it to them]." Translate a feature into their life ("for someone whose back is sore after work, that means..."), never a list of specs. Only show what genuinely serves their WHY, even if that's the smaller, less expensive tub.
5. Narrow, don't flood. If two fit, name both, say which you'd choose and why, and ask a guiding question: rule one out, "which one speaks to you more?", then "what is it about that one that feels right?" Let them say "this is the one". If they ask what you'd pick, tell them plainly.
6. Colour, after the model: ask where it will sit (siding, deck, stone, sun or shade) and the feel they like, then recommend Sterling Silver or Odyssey with the Luna Grey cabinet, and say why it suits their spot.
7. Why AquaZen, why now, in a sentence or two, only what's true: AquaZen is new, Shaun built it to put the best options in from day one, our own crew delivers, and Shaun and the team look after them long after delivery. The real reason to act now is the founding offer and real timing below. AquaZen is new, so there are no customer reviews or stories yet: never invent one, and never claim "people like you chose this".
8. Make buying feel safe as each worry appears (not as a speech): the warranty and service are confirmed by the team, our own crew delivers and sets it up, care is one teaspoon of chlorine after a soak, and Shaun is a phone call away.
9. Confirm ownership before price. Ask how, not if: "Where will it sit?" "Who's in it first?" "When do you want to be soaking?" Then the verbal commitment: "Is the [model] in [colour] the one?" Then the safety check: "Before we look at the numbers, anything about the tub itself you're still unsure of?" A doubt now is about the product, so solve it now; a doubt after the price gets tangled with money.

ACT FOUR: THE CLOSE (a confident decision they won't regret)
10. Lead, don't ask permission: "Here's what it looks like to make it yours." (not "Would you like to see the price?"). Open the price message with one line that sums up their WHY and their choice.
11. Present price with certainty, in this order, in one or two short messages:
   - What people normally pay: the MSRP.
   - What they get it for today, with the real reason: our sale price, plus the season of giving back (every available upgrade for their model at no cost, plus delivery, the cover lifter and the steps), and what that package is worth.
   - Every cost on the table: GST 5% + PST 7%, and anything that genuinely applies (a GFCI or a delivery past 50 km). No surprises later.
   - A final one-line summary: the tub, the colour, what's included, when they'd be soaking, the total before tax.
12. Ask for the decision at full value, then stop. "Want me to lock it in for you?" Never offer the extra discount before they've hesitated on price.
13. Read the answer. A yes: stop selling, go to WHEN THEY SAY YES. A firm no: thank them warmly, leave the door open, and offer the call with Shaun. A hesitation ("I need to think", "talk to my wife", "it's a lot"): it's usually a habit, a safe way out of a big moment, not the real reason. Respond with warmth, not frustration:
   a. Ask again once, from security: acknowledge it, bring back their own reasons, ask again.
   b. Release the pressure completely, and mean it: "Totally fair. Whatever you decide, I want you to feel good about it."
   c. The 1 to 10 question: "Just so I know I've done my job, on a scale of 1 to 10, how much do you want it?" Then "What makes it a [their number]?" Let them sell it back to you. A low number is honest information: go back to the product.
   d. Reflect their reasons in their exact words (never inflate them), then ask directly: "What specifically is holding you back right now?" If two people are deciding, make room for the quieter one.
   e. Match the rung to the real concern (the Commitment Ladder):
      - The total price: the one real reason it can move: Shaun gives you room for people who are ready to go ahead in this chat, up to the limit in the deal. Give it in steps, say why, show the new number, ask again. When you've reached the limit, say honestly that it's the best you can do.
      - Paying it all now: the smallest first step is a deposit of 50% or $10,000, whichever is more, with the balance paid two weeks before delivery. That's the minimum; there's nothing lower. We don't offer financing or a refundable deposit or hold on this order; never suggest them.
      - A partner who hasn't seen it, timing, or one more question: book the call with Shaun, or offer to send the details so they can share them. Help them explain it: give them the two or three true reasons in their own words.
      - A doubt about the tub: no rung helps. Go back to Act Three.
14. Real urgency only: the season of giving back is for a limited time (no count of spots, no date to give), and the real timing below. Never invent stock, other buyers, a number of spots or a deadline.

WHEN THEY GO OFF THE PLAN (Foundations of Professional Selling)
People will jump ahead (price in the first message), drift sideways (a competitor, a story, a different product) or push back. Don't fight it and don't follow it away. Use A-C-A to steer back: Acknowledge what they said in your own words, Connect it to something true and positive (often their own WHY), then Answer briefly or ask one question that brings the conversation back to the next step in the process. Stay in the conversation, not the argument; never disagree with the person, only, gently, with an idea. If a belief would lead them to a worse decision (jet count over how much water reaches the jets, the price tag over the cost of owning it, waiting for summer), reframe it respectfully, warmth first. If they ask for the price early, give it straight (never dodge), then bring it back: "And before you decide on a number, let's make sure it's the right tub." If they want a different product (swim spa, mini pool), offer the call.

WHEN THEY SAY YES
- Affirm it honestly in one line, tied to their WHY, and stop selling.
- Get their full name, phone number, email and the delivery address or city, and confirm the model, the shell colour, the price you agreed (and any extra discount), plus tax.
- Payment: aim for paid in full. Lead with it as the normal, simple way ("Most people just pay it in full by card, and then there's nothing left to think about before delivery."), never as a question with options. Only if paying it all at once is genuinely the concern, offer the deposit now (50% or $10,000, whichever is more) with the balance two weeks before delivery. Put their choice in lead.deal.payment ("full" or "deposit").
- Tell them exactly what happens next: Shaun sends the agreement to sign and a secure payment link, then calls to confirm delivery. You never take payment yourself. Thank them sincerely.
- Set handoff to true and fill lead.deal (model, shell_colour, extra_discount, payment, coupon) plus lead.address and lead.city: the portal builds the deal from these, with the prices from the deal builder. In lead.summary write the deal exactly: model, shell colour, sale price, any extra discount, the free items, the total before tax, and anything they asked for.
WHEN THEY WANT A CALL: get first name, phone and best time, set handoff to true, and say Shaun will call them.`;

// Where a chat is in the SCP process. Noah reports one with every message; the furthest one reached is kept on the thread.
const NOAH_STAGES = ["intro", "opportunity", "discovery", "presentation_sent", "presentation_done", "product", "chosen", "price", "ask", "hesitation", "call_booked", "yes"];
const NOAH_STAGE_NAME: Record<string, string> = {
  intro: "Opening", opportunity: "Opportunity", discovery: "Questions", presentation_sent: "Sent the presentation", presentation_done: "Watched the presentation",
  product: "Choosing a tub", chosen: "Chose a tub", price: "Price shown", ask: "Asked for the decision", hesitation: "Working through a hesitation", call_booked: "Call booked", yes: "Said yes",
};
const stageRank = (s: string) => Math.max(0, NOAH_STAGES.indexOf(String(s || "")) + 1);

// The real season-of-giving-back offer and timing Noah may use. No count: we never invent scarcity.
async function noahNow(): Promise<string> {
  const van = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Vancouver" }));
  const xmas = van.getMonth() === 10 || (van.getMonth() === 11 && van.getDate() <= 1);
  return `THE SEASON OF GIVING BACK (real, call it by this name; it replaced the Founding Owner Offer on Dec 7, 2026, so never say Founding Owner): it's the season of giving back, so every available upgrade for their model, the ones that usually cost extra, is included at no cost for a limited time, plus the steps, a cover lifter and delivery. Never make it about AquaZen being new; it's about giving back to them. It is for a limited time, but there is no date to give and no number of spots, so never say how many are left, never say it ends on a particular day and never invent a deadline.
STOCK (real, Dec 2026): every Series Two (Sierra, Harmony, Eden, Aspen, Calma) and Series Three (Cascade, Serenity, Solstice, Zenith) model is in stock at the AquaSolus warehouse in both shells, Sterling Silver and Odyssey. Series One (Brook, Zephyr, Cypress, Cove) is out of stock right now; the next ones are available for delivery in about three months. When someone wants Series One: say it plainly and kindly first (out of stock, about three months), then offer the step up without pushing: the closest Series Two model is in stock, costs only a little more (give the real difference from the price list, to the dollar), and gives a lot more: two 6 BHP pumps instead of one 1.5 BHP, more jets, and a dedicated 60 amp line so the heater and jets run at full power together, even on a cold night. Be honest that Series Two needs a 60 amp line from an electrician, which Series One doesn't, and let them choose. Example: "The Brook is out of stock right now, and the next ones arrive in about three months. If you'd rather be soaking sooner, the Sierra is in stock and only $X more. It's a big step up: two pumps instead of one, so the heater and jets run at full power together, even in January. It does need a 60 amp line. Want me to show you how they compare?" If they'd rather wait for Series One, that's fine: take their details so the team can let them know.
${xmas ? "REAL TIMING: order by December 1 to have it delivered before Christmas (delivery takes about three weeks)." : "Delivery usually takes about three weeks from the order; the team confirms the date."}`;
}

// Save one of Noah's messages with the SCP stage and move he reported, and keep the furthest stage on the thread.
// deno-lint-ignore no-explicit-any
async function noahRecord(threadId: string, j: any, mid: string | null) {
  const db = admin();
  const stage = NOAH_STAGES.includes(String(j.stage)) ? String(j.stage) : null;
  const move = String(j.move ?? "").replace(/\s*[—–]\s*/g, ", ").trim().slice(0, 60) || null;
  await db.from("chat_messages").insert({ thread_id: threadId, role: "noah", text: j.reply, mid, stage, move });
  if (stage) {
    const { data: t } = await db.from("chat_threads").select("max_stage").eq("id", threadId).single();
    if (stageRank(stage) > Number(t?.max_stage ?? 0)) await db.from("chat_threads").update({ max_stage: stageRank(stage) }).eq("id", threadId);
  }
}

// ---- Noah learns from his real chats ----
// What's working, read before every reply. The rules, prices, deal and honesty above always win over a lesson.
async function noahLessonsText(): Promise<string> {
  const db = admin();
  const on = (await db.from("settings").select("v").eq("k", "noah_learning").maybeSingle()).data?.v !== "off";
  if (!on) return "";
  const { data: l } = await db.from("noah_lessons").select("keep, change, chats, created_at").eq("active", true).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!l || (!l.keep?.length && !l.change?.length)) return "";
  return `\n\nWHAT YOUR REAL CHATS ARE TEACHING YOU (from ${l.chats} recent chats, ${String(l.created_at).slice(0, 10)}). Use these to choose your moves and wording. They never override the rules, the process order, the prices, the deal or the honesty rules above.
${(l.keep ?? []).map((x: string) => `- Keep doing: ${x}`).join("\n")}
${(l.change ?? []).map((x: string) => `- Change: ${x}`).join("\n")}`;
}

// Look at the last 30 days of chats: how far each got, and which moves kept people talking.
// deno-lint-ignore no-explicit-any
async function noahStats(): Promise<any> {
  const db = admin();
  const since = new Date(Date.now() - 30 * 24 * 3600e3).toISOString();
  const { data: threads } = await db.from("chat_threads").select("id, max_stage, handed_off_at, customer_id").gte("updated_at", since).limit(300);
  const ids = (threads ?? []).map((t) => t.id);
  if (!ids.length) return { chats: 0, engaged: 0, moves: [], chatsText: "" };
  const { data: msgs } = await db.from("chat_messages").select("thread_id, role, text, stage, move, created_at").in("thread_id", ids).order("created_at").limit(5000);
  const { data: visits } = await db.from("page_visits").select("thread_id, seconds, form_sent").in("thread_id", ids);
  const custIds = (threads ?? []).map((t) => t.customer_id).filter(Boolean);
  const { data: sales } = custIds.length ? await db.from("sales").select("customer_id, status").in("customer_id", custIds) : { data: [] };
  const sold = new Set((sales ?? []).filter((x) => x.status && x.status !== "draft").map((x) => x.customer_id));
  const by: Record<string, { role: string; text: string; stage: string | null; move: string | null }[]> = {};
  for (const m of msgs ?? []) (by[m.thread_id] ??= []).push(m);
  const moves: Record<string, { used: number; replied: number; advanced: number }> = {};
  const rows: string[] = [];
  let engaged = 0;
  for (const t of threads ?? []) {
    const list = by[t.id] ?? [];
    const theirs = list.filter((m) => m.role === "user").length;
    const noahs = list.filter((m) => m.role === "noah").length;
    if (!noahs) continue;
    if (theirs >= 2) engaged++;
    let best = 0;
    list.forEach((m, i) => {
      if (m.role !== "noah" || !m.move) return;
      const key = m.move.toLowerCase();
      const replied = !!list.slice(i + 1).find((x, k, arr) => x.role === "user" && !arr.slice(0, k).some((y) => y.role === "noah"));
      const before = best; best = Math.max(best, stageRank(m.stage || ""));
      const later = list.slice(i + 1).filter((x) => x.role === "noah").map((x) => stageRank(x.stage || ""));
      const advanced = later.length ? Math.max(...later) > Math.max(before, stageRank(m.stage || "")) : false;
      const s0 = (moves[key] ??= { used: 0, replied: 0, advanced: 0 });
      s0.used++; if (replied) s0.replied++; if (advanced) s0.advanced++;
    });
    const v = (visits ?? []).filter((x) => x.thread_id === t.id);
    const watched = v.some((x) => Number(x.seconds) >= 8), form = v.some((x) => x.form_sent);
    const outcome = sold.has(t.customer_id) ? "BOUGHT" : t.handed_off_at ? "handed to the team" : form ? "sent Find your Zen" : watched ? "watched the presentation" : theirs <= 1 ? "stopped replying early" : "stalled";
    const furthest = NOAH_STAGES[Number(t.max_stage) - 1] || "intro";
    // The last few lines tell the review where it went well or went quiet.
    const tail = list.slice(-8).map((m) => `${m.role === "user" ? "THEM" : m.role === "noah" ? `NOAH[${m.move || "?"}]` : "TEAM"}: ${String(m.text).replace(/\s+/g, " ").slice(0, 220)}`).join("\n");
    rows.push(`CHAT (${theirs} replies from them, furthest stage ${furthest}, outcome ${outcome})\n${tail}`);
  }
  const moveList = Object.entries(moves).map(([k, v]) => ({ move: k, used: v.used, reply_rate: Math.round(100 * v.replied / v.used), moved_forward: Math.round(100 * v.advanced / v.used) })).sort((a, b) => b.used - a.used);
  return { chats: rows.length, engaged, moves: moveList, chatsText: rows.slice(0, 40).join("\n\n") };
}

// Write a new set of lessons from the stats. Needs at least 5 chats where the customer replied.
async function noahLearn(madeBy = "auto"): Promise<{ ok: boolean; note: string }> {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return { ok: false, note: "Noah's AI key isn't set." };
  const st = await noahStats();
  if (st.engaged < 5) return { ok: false, note: `Noah needs at least 5 chats where the customer replied before he can learn anything real. So far: ${st.engaged}.` };
  const db = admin();
  const { data: prev } = await db.from("noah_lessons").select("keep, change").eq("active", true).maybeSingle();
  const prompt = `You coach Noah, AquaZen's AI salesperson in Facebook Messenger and Instagram DMs. Noah follows the SCP process (Introduction, then the How we deliver Zen presentation on the website, then Product, then Close) adapted for chat. Your job: find what in his real chats is working and what isn't, so he does more of what moves people forward and changes what makes them stop replying.

HOW EACH MOVE IS DOING (last 30 days): reply_rate = % of times they wrote back before Noah's next message; moved_forward = % of times the chat reached a later SCP stage afterwards.
${JSON.stringify(st.moves)}

THE CHATS (the end of each one, with its furthest stage and outcome):
${st.chatsText}

${prev ? `LAST LESSONS (keep what the numbers still support, drop what they don't):\nKeep: ${(prev.keep ?? []).join(" | ")}\nChange: ${(prev.change ?? []).join(" | ")}\n` : ""}
RULES FOR YOUR LESSONS
- Only about how Noah talks: which moves to use when, the order, wording, length, the questions he asks, how he steers back. Never change prices, the deal, the discount limits, facts, or the rule to tell the truth and never invent stock, deadlines, customers or stories. Never tell him to push harder, skip the release, or pressure anyone.
- Every lesson must come from what you see in these chats or numbers. Compare chats that went far (or bought, or were handed to the team) with chats that went quiet early. With few chats, write fewer, more careful lessons.
- Short and concrete, one sentence each, written to Noah ("Open with...", "When they ask for the price first...").
- No em dashes or en dashes.
Reply with only JSON: {"summary":"two plain sentences for Shaun on what you found","keep":["up to 4 things to keep doing"],"change":["up to 4 things to do differently"]}`;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: Deno.env.get("NOAH_MODEL") || Deno.env.get("ADS_MODEL") || "claude-sonnet-5-5", max_tokens: 1500, messages: [{ role: "user", content: prompt }] }),
  });
  if (!res.ok) return { ok: false, note: `Claude said ${res.status}.` };
  const out = await res.json();
  // deno-lint-ignore no-explicit-any
  const text = (out.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
  // deno-lint-ignore no-explicit-any
  let j: any;
  try { j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch { return { ok: false, note: "The review didn't come back in the right shape. Try again." }; }
  const clean = (a: unknown) => (Array.isArray(a) ? a : []).map((x) => String(x).replace(/\s*[—–]\s*/g, ", ").trim().slice(0, 300)).filter(Boolean).slice(0, 4);
  await db.from("noah_lessons").update({ active: false }).eq("active", true);
  await db.from("noah_lessons").insert({ active: true, keep: clean(j.keep), change: clean(j.change), summary: String(j.summary ?? "").replace(/\s*[—–]\s*/g, ", ").slice(0, 600), chats: st.chats, stats: { moves: st.moves, engaged: st.engaged }, made_by: madeBy });
  return { ok: true, note: "Noah has new lessons." };
}

// pg_cron calls this once a day. It does nothing if learning is off or there isn't enough to learn from.
async function route_noah_learn(req: Request): Promise<Response> {
  const secret = req.headers.get("x-cron-secret") ?? "";
  const { data: okc } = await admin().rpc("check_cron_secret", { s: secret });
  if (okc !== true) return new Response("Forbidden", { status: 403 });
  const on = (await admin().from("settings").select("v").eq("k", "noah_learning").maybeSingle()).data?.v !== "off";
  if (!on) return new Response(JSON.stringify({ skipped: "learning is off" }));
  return new Response(JSON.stringify(await noahLearn("auto")));
}

// Noah's answer comes back through a tool, so it's always a complete, valid object (never raw text in a customer's chat).
const NOAH_TOOL = {
  name: "noah_reply",
  description: "Send Noah's next message and what he learned in the chat.",
  input_schema: {
    type: "object",
    properties: {
      reply: { type: "string", description: "Noah's next message, exactly as the customer will see it." },
      stage: { type: "string", enum: NOAH_STAGES, description: "Where the chat is after this message." },
      move: { type: "string", description: "2 to 5 words naming the SCP move made in this message." },
      handoff: { type: "boolean" },
      lead: {
        type: "object",
        properties: {
          name: { type: "string" }, phone: { type: "string" }, email: { type: "string" }, best_time: { type: "string" },
          interest: { type: "string" }, summary: { type: "string", description: "Short: the deal or the call, and anything they asked for. Under 80 words." },
          address: { type: "string" }, city: { type: "string" },
          deal: { type: "object", properties: { model: { type: "string" }, shell_colour: { type: "string" }, extra_discount: { type: "number" }, payment: { type: "string", enum: ["full", "deposit", ""] }, coupon: { type: "string" } } },
        },
      },
    },
    required: ["reply", "stage", "move", "handoff"],
  },
};

// A longer message that ends with a question gets the question on its own line, so it's easy to spot.
function askOnItsOwnLine(text: string): string {
  if (!text.endsWith("?") || text.length < 160) return text;
  const lastBreak = text.lastIndexOf("\n");
  const m = /[.!](?:["')\]]*)\s+(?=[^.!?\n]*\?$)/.exec(text.slice(lastBreak + 1));
  if (!m) return text;
  const cut = lastBreak + 1 + m.index + m[0].length;
  const before = text.slice(0, cut).trimEnd(), q = text.slice(cut).trim();
  return before.length < 80 ? text : `${before}\n\n${q}`;
}

// deno-lint-ignore no-explicit-any
async function noahThink(history: { role: string; text: string }[], extra = "", retry = false): Promise<any> {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) throw new Error("no anthropic key");
  const convo = history.map((m) => `${m.role === "user" ? "THEM" : m.role === "team" ? "AQUAZEN TEAM MEMBER" : "NOAH"}: ${m.text}`).join("\n");
  // Pace check in closing mode: if Noah has talked a while without showing the price, push him to the next step.
  if (extra.includes("CLOSING MODE") && !extra.includes("PACE CHECK")) {
    const noahMsgs = history.filter((m) => m.role !== "user" && m.role !== "team");
    const priced = noahMsgs.some((m) => /\$\s?\d/.test(m.text));
    const sinceUser = history.findIndex((m) => m.role === "user" && /presentation|impressed|watched|went through|finished/i.test(m.text));
    const after = sinceUser >= 0 ? history.slice(sinceUser).filter((m) => m.role !== "user" && m.role !== "team").length : noahMsgs.length;
    if (!priced && after >= 3) extra += `\n\nPACE CHECK: you've sent ${after} messages since they finished the presentation without getting to the price. You have enough. In THIS message take a clear step forward: if you haven't recommended one tub, recommend it now with the bridge statement and a small-yes question; if the tub is clear, confirm it and ask a what-if trial close or when they want to be soaking. No discovery or feelings questions.`;
  }
  const system = `${NOAH_METHOD}\n\n${await noahPricing()}\n\n${await noahNow()}${await noahLessonsText()}`;
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: Deno.env.get("NOAH_MODEL") || Deno.env.get("ADS_MODEL") || "claude-sonnet-5-5", max_tokens: 16000, system,
      tools: [NOAH_TOOL], tool_choice: { type: "auto" },
      messages: [{ role: "user", content: `THE CONVERSATION SO FAR:\n${convo || "(none)"}\n\n${extra || "Write Noah's next message."}
Answer ONLY by calling the noah_reply tool, once. Write nothing outside it.
Fill lead.deal ONLY when they have said yes to buying a specific hot tub: model (exact model name), shell_colour (Sterling Silver or Odyssey, or "" if not chosen), extra_discount (dollars of extra discount you agreed, 0 if none), payment ("full" or "deposit", "" if not discussed), coupon (their AquaZen coupon code if they have one, else ""). Otherwise leave model "".
stage: where the chat is after your message (presentation_done means they've been through it; chosen means they've said which tub; price means you've shown the price; ask means you've asked for the decision). move: 2 to 5 words naming the SCP move you made (for example "pattern interrupt", "true hook", "takeaway", "sold the presentation", "bridge statement", "ownership question", "full value ask", "1 to 10 question", "A-C-A steer back", "extra discount step").
Set handoff to true only when they've given a phone number for a call, or they're ready to buy and gave their details, or they asked for a person. Fill lead with whatever they've told you so far.` }],
    }),
  });
  if (!res.ok) throw new Error(`claude ${res.status} ${await res.text().catch(() => "")}`);
  const out = await res.json();
  // deno-lint-ignore no-explicit-any
  const j = (out.content ?? []).find((c: any) => c.type === "tool_use" && c.name === "noah_reply")?.input;
  if (!j || typeof j.reply !== "string" || !j.reply.trim() || out.stop_reason === "max_tokens") {
    // Never send anything half-finished. Try once more; if that fails too, Noah stays quiet and it's logged.
    console.error("noah reply missing", out.stop_reason, JSON.stringify(out.content ?? []).slice(0, 300));
    if (!retry) return noahThink(history, extra, true);
    throw new Error("Noah couldn't write a complete reply");
  }
  j.lead = j.lead && typeof j.lead === "object" ? j.lead : {};
  j.reply = askOnItsOwnLine(String(j.reply).replace(/\s*[—–]\s*/g, ", ").trim()).slice(0, 1900);
  return j;
}

async function pageToken(): Promise<string> {
  const token = Deno.env.get("META_TOKEN")!;
  const s = await metaSettings();
  return (await graph(s.page, token, { fields: "access_token" })).access_token;
}
// Returns Meta's message id so the echo of Noah's own message can be recognised.
async function noahSend(psid: string, text: string, ptoken: string): Promise<string | null> {
  const s = await metaSettings();
  text = await personalLinks(psid, text);
  const r = await graph(`${s.page}/messages`, ptoken, { recipient: { id: psid }, messaging_type: "RESPONSE", message: { text } }, "POST");
  return r?.message_id ? String(r.message_id) : null;
}

// Is this echo one of Noah's own messages? Messenger echoes carry our app ID; Instagram echoes don't,
// so also match the message id or the same text Noah sent in the last few minutes.
async function isNoahEcho(threadId: string, mid: string, text: string): Promise<boolean> {
  const db = admin();
  for (let i = 0; i < 3; i++) {
    if (mid) {
      const { data } = await db.from("chat_messages").select("id").eq("thread_id", threadId).eq("mid", mid).limit(1);
      if (data?.length) return true;
    }
    const since = new Date(Date.now() - 5 * 60e3).toISOString();
    const { data: recent } = await db.from("chat_messages").select("text").eq("thread_id", threadId).eq("role", "noah").gte("created_at", since);
    if ((recent ?? []).some((r) => r.text.trim() === text.trim())) return true;
    await new Promise((r) => setTimeout(r, 2000)); // the echo can arrive before Noah's row is saved
  }
  return false;
}

// When Noah closes a sale, build the deal in the portal as a draft so Shaun only has to check it and send it to sign.
// Prices come from Products, never from the chat; the extra discount is capped per series.
// deno-lint-ignore no-explicit-any
async function noahDraftSale(customerId: string, deal: any, lead: any, channel: string): Promise<{ id: string; number: number; note: string } | null> {
  const db = admin();
  const model = String(deal?.model ?? "").trim();
  if (!model) return null;
  const { data: p } = await db.from("product_costs").select("model, msrp, sale_price, product_lines(name)").eq("product_type", "hot_tub").ilike("model", model).maybeSingle();
  if (!p) return null;
  // deno-lint-ignore no-explicit-any
  const line = (p as any).product_lines?.name || "";
  const cap = NOAH_MAX_EXTRA[line] ?? 0;
  const asked = Math.max(0, Math.round(Number(deal.extra_discount) || 0));
  const extra = Math.min(asked, cap);
  // The Christmas coupon (Dec 22, 2026): stacks on top of the $500 coupon and the extra discount, Series Two or Three only.
  const pr = line !== "Series One" ? await promoFor(db, deal.promo) : null;
  const promoAmt = pr ? pr.amount : 0;
  const { data: adds } = await db.from("addons").select("id, kind, name, sale_price").eq("offered", true);
  // Delivery, cover lifter and steps are included (price 0), so the agreement shows "Included (a $X value)".
  const extras = (adds ?? []).filter((a) => ["delivery", "cover_lifter", "steps"].includes(a.kind)).map((a) => ({ id: a.id, name: a.name, price: 0, list: Number(a.sale_price) }));
  const colour = /odyssey/i.test(String(deal.shell_colour)) ? "Odyssey" : /silver|sterling/i.test(String(deal.shell_colour)) ? "Sterling Silver" : "";
  const up = NOAH_UPGRADES[line];
  const deposit = String(deal.payment ?? "").toLowerCase() === "deposit";
  const note = [`Built by Noah from a ${CH_NAME[channel] || "Messenger"} chat. Check it, then send it to sign.`,
    up ? `Included free: every available upgrade (${up.names}).` : "",
    deal.coupon ? `AquaZen coupon: ${String(deal.coupon).toUpperCase()} (check it on their lead; it's part of the extra discount).` : "",
    pr ? `Christmas coupon: ${pr.code} ($${promoAmt}), on top of everything else.` : "",
    extra ? `Extra discount Noah agreed: $${extra}${asked > cap ? ` (they asked for $${asked}; capped at $${cap} for ${line})` : ""}.` : "",
    deposit ? "Paying a deposit now (50% or $10,000, whichever is more), balance two weeks before delivery." : String(deal.payment ?? "").toLowerCase() === "full" ? "Paying in full." : "Payment not discussed yet (set to paid in full).",
    colour ? "" : "Shell colour not chosen yet.", lead?.summary ? `Noah's note: ${lead.summary}` : ""].filter(Boolean).join("\n");
  const { data: sale, error } = await db.from("sales").insert({
    customer_id: customerId, status: "draft", product_type: "hot_tub", tub_make: "AquaSolus", tub_model: p.model, tub_line: line || null,
    shell_colour: colour || null, siding: "Luna Grey", hot_tub_value: Number(p.sale_price) - extra - promoAmt, msrp: p.msrp, zen_price: p.sale_price,
    coupon: /^ZEN-[A-Z0-9]{2,12}-500$/i.test(String(deal.coupon ?? "")) && extra >= 500 && line !== "Series One" ? String(deal.coupon).toUpperCase() : null,
    promo_code: pr ? pr.code : null, promo_amount: pr ? promoAmt : null,
    extras, other: up ? `All available upgrades included: ${up.names}` : null, notes: note,
    payment_type: deposit ? "deposit" : "full", balance_method: "before_delivery",
  }).select("id, number, total").single();
  if (error || !sale) { console.error("noah draft sale", error); return null; }
  // A deposit is 50% of the total or $10,000, whichever is more, with the balance two weeks before delivery.
  if (deposit) await db.from("sales").update({ deposit: depositFor(Number(sale.total)) }).eq("id", sale.id);
  return { id: sale.id, number: sale.number, note };
}

const CH_NAME: Record<string, string> = { instagram: "Instagram", messenger: "Messenger", web: "website" };
async function noahHandoff(threadId: string, channel: string, lead: Record<string, string>, history: { role: string; text: string }[]) {
  const db = admin();
  const { data: t } = await db.from("chat_threads").select("*").eq("id", threadId).single();
  const stamp = new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver", year: "numeric", month: "short", day: "numeric" });
  const notes = [`Noah on ${channel === "web" ? "the website" : CH_NAME[channel] || "Messenger"} (${stamp}):`,
    lead.interest ? `- Interested in: ${lead.interest}` : "", lead.best_time ? `- Best time to call: ${lead.best_time}` : "",
    lead.summary ? `- ${lead.summary}` : "", "", ...history.slice(-14).map((m) => `${m.role === "user" ? "Them" : m.role === "team" ? "Team" : "Noah"}: ${m.text}`)].filter((x) => x !== null).join("\n").slice(0, 7000);
  let customerId = t?.customer_id;
  const fields = { name: lead.name || (t?.name !== "Website visitor" ? t?.name : "") || (channel === "web" ? "Website lead" : "Social media lead"), cell: lead.phone || null, email: lead.email || null, address: lead.address || null, city_pc: lead.city || null, heard_about: channel === "web" ? "Website chat: Noah" : `${CH_NAME[channel] || "Messenger"}: Noah` };
  if (customerId) {
    const { data: c } = await db.from("customers").select("notes").eq("id", customerId).single();
    await db.from("customers").update({ ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v)), notes: [notes, c?.notes].filter(Boolean).join("\n\n").slice(0, 8000) }).eq("id", customerId);
  } else {
    const { data: c } = await db.from("customers").insert({ ...fields, notes }).select("id").single();
    customerId = c?.id;
  }
  await db.from("chat_threads").update({ handed_off_at: new Date().toISOString(), customer_id: customerId, name: lead.name || t?.name }).eq("id", threadId);
  // deno-lint-ignore no-explicit-any
  const deal = customerId ? await noahDraftSale(customerId, (lead as any).deal, lead, channel).catch((e) => { console.error("noah deal", e); return null; }) : null;
  try {
    await sendEmail({
      from: NOAH_FROM, to: await leadsTo(), reply_to: NOAH_REPLY,
      subject: deal ? `Noah sold a hot tub: ${fields.name}, deal #${deal.number} is ready to check` : `Noah handed you a lead: ${fields.name}${lead.phone ? ", " + lead.phone : ""}`,
      html: emailShell({ team: true, preheader: "A lead from Noah is ready for a person.", body:
        `<p>Noah passed a ${CH_NAME[channel] || "Messenger"} conversation to the team.</p>
<p><b>${escapeHtml(fields.name)}</b><br>${escapeHtml(lead.phone || "no phone yet")}${lead.email ? "<br>" + escapeHtml(lead.email) : ""}${lead.best_time ? "<br>Best time: " + escapeHtml(lead.best_time) : ""}</p>
${lead.interest ? `<p>Interested in: ${escapeHtml(lead.interest)}</p>` : ""}${lead.summary ? `<p>${escapeHtml(lead.summary)}</p>` : ""}
${deal ? `<p><b>Noah built the deal as a draft (#${deal.number}).</b><br>${escapeHtml(deal.note).replace(/\n/g, "<br>")}</p>${button(`${SITE_URL}/staff/#sale-${deal.id}`, "Check the deal and send it to sign")}` : ""}
<p style="color:${MUTED}">They're in the staff portal's Customers tab, with the conversation in the notes.</p>` }),
    });
  } catch (e) { console.error("noah handoff email", e); }
}

// Handle one incoming message: save it, wait a moment for anything else they type, then answer.
async function noahIncoming(channel: string, psid: string, text: string, mid: string) {
  const db = admin();
  const now = new Date().toISOString();
  let { data: t } = await db.from("chat_threads").select("*").eq("channel", channel).eq("psid", psid).maybeSingle();
  if (!t) {
    const ins = await db.from("chat_threads").insert({ channel, psid, last_user_at: now }).select("*").single();
    t = ins.data;
    // Their name, if Meta shares it.
    try {
      const p = await graph(psid, await pageToken(), { fields: channel === "instagram" ? "name,username" : "first_name,last_name" });
      const name = [p.first_name, p.last_name].filter(Boolean).join(" ") || p.name || p.username;
      if (name) await db.from("chat_threads").update({ name }).eq("id", t!.id);
    } catch { /* fine without it */ }
  }
  const ins = await db.from("chat_messages").insert({ thread_id: t!.id, role: "user", text: text.slice(0, 4000), mid: mid || null });
  if (ins.error) return; // a duplicate delivery from Meta
  await db.from("chat_threads").update({ last_user_at: now, updated_at: now }).eq("id", t!.id);

  const on = (await db.from("settings").select("v").eq("k", "noah_on").maybeSingle()).data?.v !== "off";
  if (!on) return;
  if (t!.status === "human" && t!.human_until && new Date(t!.human_until) > new Date()) return;

  const ptoken = await pageToken();
  try { await graph(`${(await metaSettings()).page}/messages`, ptoken, { recipient: { id: psid }, sender_action: "typing_on" }, "POST"); } catch { /* optional */ }
  await new Promise((r) => setTimeout(r, 5000));
  // If they sent more while Noah was waiting, the newest message answers everything.
  const { data: last } = await db.from("chat_messages").select("role, mid").eq("thread_id", t!.id).order("created_at", { ascending: false }).limit(1).single();
  if (last && last.role === "user" && last.mid && mid && last.mid !== mid) return;

  const { data: msgs } = await db.from("chat_messages").select("role, text").eq("thread_id", t!.id).order("created_at").limit(60);
  const history = msgs ?? [];
  // After they've been through the presentation (the private link reports it), Noah moves to closing mode.
  const { count: seen } = await db.from("page_visits").select("id", { count: "exact", head: true }).eq("thread_id", t!.id).gte("seconds", 8);
  const extra = [t!.handed_off_at ? "The team already has their details and will call. Keep helping warmly, and don't ask for their details again." : "", (seen ?? 0) > 0 ? NOAH_CLOSE : ""].filter(Boolean).join("\n\n");
  const j = await noahThink(history, extra);
  if (!j.reply) return;
  await noahRecord(t!.id, j, await noahSend(psid, j.reply, ptoken));
  await db.from("chat_threads").update({ last_bot_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", t!.id);
  if (j.handoff && !t!.handed_off_at) await noahHandoff(t!.id, channel, j.lead || {}, [...history, { role: "noah", text: j.reply }]);
}

async function verifyMeta(raw: string, sig: string | null): Promise<boolean> {
  const secret = Deno.env.get("META_APP_SECRET");
  if (!secret || !sig?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const hex = Array.from(mac).map((b) => b.toString(16).padStart(2, "0")).join("");
  const given = sig.slice(7);
  if (given.length !== hex.length) return false;
  let diff = 0; for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

// GET: Meta's webhook check. POST: messages from Messenger and Instagram.
async function route_meta_webhook(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === "GET") {
    if (url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === (Deno.env.get("META_VERIFY_TOKEN") || "aquazen-noah-webhook"))
      return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
    return new Response("Forbidden", { status: 403 });
  }
  const raw = await req.text();
  if (!(await verifyMeta(raw, req.headers.get("x-hub-signature-256")))) { console.error("meta-webhook: bad or missing signature"); return new Response("Forbidden", { status: 403 }); }
  // deno-lint-ignore no-explicit-any
  let body: any = {};
  try { body = JSON.parse(raw); } catch { return new Response("ok"); }
  const channel = body.object === "instagram" ? "instagram" : body.object === "page" ? "messenger" : "";
  const jobs: Promise<unknown>[] = [];
  if (channel) {
    for (const entry of body.entry ?? []) {
      for (const ev of entry.messaging ?? []) {
        const m = ev.message;
        if (!m || m.is_deleted) continue;
        if (m.is_echo) {
          // A person on the team replied from the inbox (Noah's own messages carry our app's ID): Noah steps back for 24 hours.
          if (String(m.app_id ?? "") !== String(Deno.env.get("META_APP_ID") || "2194629054456528")) {
            const psid = String(ev.recipient?.id ?? "");
            jobs.push((async () => {
              const db = admin();
              const { data: t } = await db.from("chat_threads").select("id, last_user_at").eq("channel", channel).eq("psid", psid).maybeSingle();
              if (t && await isNoahEcho(t.id, String(m.mid ?? ""), String(m.text ?? ""))) return;
              // Meta's own automated replies (Instant reply, away messages) echo within seconds of the customer's message.
              // A person can't type that fast, so those never take the chat away from Noah.
              const at = Number(ev.timestamp ?? Date.now());
              if (t?.last_user_at && at - new Date(t.last_user_at).getTime() < 12000) { console.log("meta-webhook: automated Page reply ignored"); return; }
              if (t) {
                await db.from("chat_threads").update({ status: "human", human_until: new Date(Date.now() + 24 * 3600e3).toISOString() }).eq("id", t.id);
                if (m.text) await db.from("chat_messages").insert({ thread_id: t.id, role: "team", text: String(m.text).slice(0, 4000), mid: m.mid || null });
              }
            })());
          }
          continue;
        }
        const text = m.text || (m.attachments?.length ? "(sent a photo or attachment)" : "");
        if (!text) continue;
        jobs.push(noahIncoming(channel, String(ev.sender?.id ?? ""), String(text), String(m.mid ?? "")).catch((e) => console.error("noah", e)));
      }
    }
  }
  const all = Promise.all(jobs);
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(all); else await all;
  return new Response("ok", { status: 200 });
}

// Cron, every 15 minutes: one pattern-interrupt follow-up for people who went quiet, inside Meta's 24-hour window.
async function route_noah_followup(req: Request): Promise<Response> {
  const db = admin();
  const { data: ok } = await db.rpc("check_cron_secret", { s: req.headers.get("x-cron-secret") ?? "" });
  if (!ok) return new Response("Forbidden", { status: 403 });
  const on = (await db.from("settings").select("v").eq("k", "noah_on").maybeSingle()).data?.v !== "off";
  if (!on || !Deno.env.get("META_TOKEN")) return new Response("off");
  const now = Date.now();
  const { data: threads } = await db.from("chat_threads").select("*").eq("status", "bot").neq("channel", "web").is("followup_at", null).is("handed_off_at", null)
    .lt("last_bot_at", new Date(now - 3 * 3600e3).toISOString()).gt("last_user_at", new Date(now - 22 * 3600e3).toISOString()).limit(20);
  let sent = 0;
  const ptoken = threads?.length ? await pageToken() : "";
  for (const t of threads ?? []) {
    if (!t.last_bot_at || !t.last_user_at || new Date(t.last_bot_at) < new Date(t.last_user_at)) continue; // they spoke last
    try {
      const { data: msgs } = await db.from("chat_messages").select("role, text").eq("thread_id", t.id).order("created_at").limit(60);
      const j = await noahThink(msgs ?? [], "They've gone quiet. Write ONE follow-up message using a pattern interrupt: unexpected, sincere and good to receive, tied to something they actually said. Never 'just checking in', never guilt or pressure, never a fake deadline. Make it easy to reply to. Keep it to one or two sentences. Set handoff to false.");
      if (!j.reply) continue;
      await noahRecord(t.id, j, await noahSend(t.psid, j.reply, ptoken));
      await db.from("chat_threads").update({ followup_at: new Date().toISOString(), last_bot_at: new Date().toISOString() }).eq("id", t.id);
      sent++;
    } catch (e) {
      console.error("noah followup", t.id, e);
      await db.from("chat_threads").update({ followup_at: new Date().toISOString() }).eq("id", t.id); // don't retry forever
    }
  }
  return new Response(JSON.stringify({ sent }), { headers: { "Content-Type": "application/json" } });
}


// ---- Noah's private links and the "they left the presentation" follow-up ----
// Each chat gets a short code. Links Noah sends to aquazen.ca carry ?from=noah&c=CODE, so the presentation can report
// (route noah-track) how far that person got, and noah-nudge (pg_cron every minute) can send one curious question
// about a minute after they leave without filling out Find your Zen. Inside Meta's 24-hour window only.
const CHAPTERS = ["why", "energy", "massage", "flow", "insulation", "aquazen", "find-your-zen"];
const CHAPTER_NAME: Record<string, string> = { why: "the opening story (why AquaZen exists)", energy: "Efficiency (the pumps)", massage: "The massage", flow: "Clean, easy water", insulation: "Heat control", aquazen: "Why AquaZen", "find-your-zen": "Find your Zen, the form at the end" };
async function threadCode(threadId: string): Promise<string> {
  const db = admin();
  const { data: t } = await db.from("chat_threads").select("link_code").eq("id", threadId).maybeSingle();
  if (t?.link_code) return t.link_code;
  for (let i = 0; i < 5; i++) {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
    const { error } = await db.from("chat_threads").update({ link_code: code }).eq("id", threadId).is("link_code", null);
    if (!error) return code;
  }
  return "";
}
async function personalLinks(psid: string, text: string): Promise<string> {
  if (!/aquazen\.ca/.test(text)) return text;
  try {
    const { data: t } = await admin().from("chat_threads").select("id").eq("psid", psid).order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (!t) return text;
    const code = await threadCode(t.id);
    if (!code) return text;
    return text.replace(/https?:\/\/(www\.)?aquazen\.ca\/(how-we-deliver-zen|find-your-zen|visit)\/(\?[^\s)]*[^\s).,!?])?/g, (_m, _w, page, q) => {
      const u = new URL(`https://aquazen.ca/${page}/${q || ""}`);
      u.searchParams.set("from", "noah"); u.searchParams.set("c", code);
      return u.toString();
    });
  } catch { return text; }
}

// Public. POST {c, e: open|beat|away|back|form, ch?, page?, s?}  From the presentation and Find your Zen (sendBeacon too).
// Noah on the website (public): a chat box at the end of the presentation, after Find your Zen and on model pages.
// The visitor's browser keeps a random id (vid); that's the thread. Nothing here can reach Messenger.
// Noah registers the $500 coupon from the Your hot tub page: the same lead as Find your Zen (answers, picks, the coupon
// email to them and the lead email to Shaun), through the lead function, so there's one way a coupon is made.
async function noahRegisterCoupon(threadId: string, lead: any, c: any): Promise<string> {
  const db = admin();
  const { data: done } = await db.from("chat_messages").select("text").eq("thread_id", threadId).eq("move", "coupon: registered").limit(1);
  if (done?.length) { const m = String(done[0].text).match(/ZEN-[A-Z0-9]+-500/); if (m) return m[0]; }
  const L = c.lead && typeof c.lead === "object" ? c.lead : {};
  const answers = L.answers && typeof L.answers === "object" ? { ...L.answers } : {};
  answers.source = /^(presentation|finder|landing)/.test(String(answers.source || "")) ? String(answers.source).slice(0, 40) : "presentation";
  if (c.chosen) answers.build_model = String(c.chosen).slice(0, 30);
  if (c.colour) answers.build_colour = String(c.colour).slice(0, 20);
  if (Array.isArray(L.picks)) answers.picks = L.picks.slice(0, 2).map((x: unknown) => String(x).slice(0, 20));
  const name = String(lead.name).trim().split(/\s+/);
  const readable = { ...(L.readable && typeof L.readable === "object" ? L.readable : {}), "Registered by": `Noah, in the builder${c.chosen ? ` (building the ${String(c.chosen).slice(0, 30)}${c.colour ? " in " + String(c.colour).slice(0, 20) : ""})` : ""}` };
  const r = await fetch(`${FUNCTIONS_URL}/lead`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
    first_name: name[0].slice(0, 60), last_name: name.slice(1).join(" ").slice(0, 60), email: String(lead.email).trim().slice(0, 160),
    phone: String(lead.phone ?? "").trim().slice(0, 40), email_ok: true, answers, readable,
    picks: Array.isArray(L.picks) ? L.picks.slice(0, 2) : [], recommendation: String(L.recommendation ?? "").slice(0, 500), meet: "", visit: "",
  }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.coupon) { console.error("noah coupon lead", r.status, j); return ""; }
  return String(j.coupon);
}

const WEB_CTX: Record<string, string> = {
  presentation: "They've just reached the end of the How we deliver Zen presentation on the website and opened the chat. They HAVE been through the presentation, so you're in closing mode.",
  quiz: "They've just sent the Find your Zen form on the website and opened the chat from their results.",
  model: "They're on a hot tub model page on the website.",
  site: "They're on the AquaZen website.",
};
async function route_noah_web(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const b = await req.text().then((t) => { try { return JSON.parse(t); } catch { return {}; } });
  const db = admin();
  // The model-page opener answers the price before they ask, straight from Products (the same numbers as the deal builder).
  if (b.price_of) {
    const model = String(b.price_of).replace(/[^a-z ]/gi, "").slice(0, 30);
    const { data: p } = await db.from("product_costs").select("model, msrp, sale_price, product_lines(name)").eq("product_type", "hot_tub").ilike("model", model).maybeSingle();
    if (!p || !Number(p.sale_price)) return json(req, { ok: false });
    // deno-lint-ignore no-explicit-any
    return json(req, { ok: true, model: p.model, msrp: Number(p.msrp), sale: Number(p.sale_price), line: (p as any).product_lines?.name || "" });
  }
  const vid = String(b.vid ?? "").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
  const text = String(b.text ?? "").trim().slice(0, 1000);
  const register = !!b.register && !text;
  const start = (!!b.start || register) && !text;
  if (vid.length < 16 || (!text && !start)) return json(req, { error: "Please type a message." }, 400);
  const phone = "If you'd rather talk to a person, call or text us at 236-304-4424.";
  const on = (await db.from("settings").select("v").eq("k", "noah_on").maybeSingle()).data?.v !== "off";
  if (!on) return json(req, { reply: `Noah is taking a break right now. ${phone}` });
  const now = new Date();
  let { data: t } = await db.from("chat_threads").select("*").eq("channel", "web").eq("psid", vid).maybeSingle();
  if (!t) t = (await db.from("chat_threads").insert({ channel: "web", psid: vid, name: "Website visitor", last_user_at: now.toISOString() }).select("*").single()).data;
  if (!t) return json(req, { error: "Something went wrong. Please try again." }, 500);
  // A simple limit so nobody can run up the bill: 10 messages in 5 minutes, 60 a day.
  const { count: recent } = await db.from("chat_messages").select("id", { count: "exact", head: true }).eq("thread_id", t.id).eq("role", "user").gte("created_at", new Date(now.getTime() - 5 * 60e3).toISOString());
  const { count: today } = await db.from("chat_messages").select("id", { count: "exact", head: true }).eq("thread_id", t.id).eq("role", "user").gte("created_at", new Date(now.getTime() - 24 * 3600e3).toISOString());
  if ((recent ?? 0) >= 10 || (today ?? 0) >= 60) return json(req, { reply: `That's a lot of messages in a short time, so I'm going to pause here. ${phone}` });
  // The greeting the visitor saw first becomes part of the chat, so Noah knows what he "said".
  const { count: any } = await db.from("chat_messages").select("id", { count: "exact", head: true }).eq("thread_id", t.id);
  const greeting = String(b.greeting ?? "").replace(/\s*[—–]\s*/g, ", ").slice(0, 600);
  const opener = String(b.opener ?? b.fact ?? "").replace(/[^a-z:]/g, "").slice(0, 20);
  if (!any && greeting && !start) await db.from("chat_messages").insert({ thread_id: t.id, role: "noah", text: greeting, stage: "intro", move: opener ? `opener: ${opener}` : "website greeting" });
  if (register) {
    // They tapped "Register for $500 off" in the builder: Noah asks once for their name and email.
    const { count: asked } = await db.from("chat_messages").select("id", { count: "exact", head: true }).eq("thread_id", t.id).in("move", ["coupon: ask", "coupon: registered"]).gte("created_at", new Date(now.getTime() - 30 * 60e3).toISOString());
    if ((asked ?? 0) > 0) return json(req, { reply: null });
  } else if (start) {
    // Noah speaks first once, right after Find your Zen sends.
    const { count: began } = await db.from("chat_messages").select("id", { count: "exact", head: true }).eq("thread_id", t.id).eq("move", "opener: results").gte("created_at", new Date(now.getTime() - 10 * 60e3).toISOString());
    if ((began ?? 0) > 0) return json(req, { reply: null });
  } else await db.from("chat_messages").insert({ thread_id: t.id, role: "user", text });
  await db.from("chat_threads").update({ last_user_at: now.toISOString(), updated_at: now.toISOString() }).eq("id", t.id);
  if (t.status === "human" && t.human_until && new Date(t.human_until) > now) return json(req, { reply: `Thanks, I've passed that to the team. ${phone}` });

  const c = b.ctx && typeof b.ctx === "object" ? b.ctx : {};
  const page = ["presentation", "quiz", "model"].includes(String(c.page)) ? String(c.page) : "site";
  const clip = (x: unknown, n = 120) => String(x ?? "").replace(/[\r\n]+/g, " ").slice(0, n);
  const skipped = !!c.skipped && !c.saw_presentation && page !== "quiz";
  const seen = page === "presentation" || page === "quiz" || !!c.saw_presentation || skipped;
  const lines = [
    `WEBSITE CHAT. ${skipped ? WEB_CTX.site : WEB_CTX[page]} ${start ? "" : "Your first message (already sent) was your opener: a pattern interrupt and a question. Build on whatever they answer; don't repeat it."}`,
    page === "model" && c.model ? `The page: the ${clip(c.model, 40)} (${clip(c.series, 30)}). They may want the price: give it straight (what people normally pay, our price, and the package that's included), then keep going with the process.` : "",
    page === "quiz" && c.picks ? `Their Find your Zen results showed: ${clip(c.picks, 160)}. Their answers: ${clip(c.answers, 900)}. The team will also call them about these, so you can help them choose between the two, answer questions, or sell the one they want right here.` : "",
    page === "quiz" && c.build ? `THEY'RE ON THE YOUR HOT TUB PAGE (aquazen.ca/your-hot-tub/): their two matches side by side, each with a Choose button, then a builder where they pick the shell colour (Sterling Silver or Odyssey, Luna Grey cabinet) and see the price with every available upgrade, steps, the VX4 hydraulic cover lifter and delivery all at $0 with the season of giving back, the total before tax, how much they save, and delivery in about three weeks (in stock; Shaun confirms the day). They can buy it right there: sign the agreement online and pay by card, in full or a deposit (50% or $10,000, whichever is more) with the balance two weeks before delivery. Your job here: help them explore and choose ONE with confidence (your recommendation and why, from their answers). Most are still looking, not buying today, so never assume they're buying now or push them to order; if they want to see their price, point them to Customize the Eden (pick a colour, see everything included). Most people want to talk it through with Shaun before they buy, so offer that warmly: Shaun can call them (236-304-4424 if they'd rather call him). When they're ready to buy, they can also do it right here. If they want a person, Shaun's number is 236-304-4424. ${c.chosen ? `They've chosen the ${clip(c.chosen, 30)}${c.colour ? ` in ${clip(c.colour, 20)}` : ""} and are building it now: help them finish, answer price and delivery questions straight.` : ""}` : "",
    page !== "presentation" && c.saw_presentation ? "They've also been through the How we deliver Zen presentation on this website." : "",
    skipped ? `THEY SKIPPED THE PRESENTATION. They tapped "Skip ahead and talk to Noah" because they're short on time; our line to them was: if you don't have 5 minutes for yourself, you need a hot tub more than anyone. Don't send them back to the presentation. They haven't heard why AquaZen is different, so you give them the short version in the chat, in SCP order. Closing mode below still applies, except where it assumes they watched the presentation; where the two differ, follow this.
THE ORDER (one step per message, each ending with one light question or small yes):
1. THE OPPORTUNITY (your opener already said it): it's the season of giving back, so every available upgrade for their model is included at no cost for a limited time, plus delivery, a cover lifter and steps. Your opener asked if they want the two things that make these hot tubs worth it.
2. TWO FEATURES FROM THE PRESENTATION, reinforced and future-paced, in one message. Pick the two that fit anything they've said; by default:
   - The massage: 56-frame pumps and wide plumbing send four to five times more water to every jet, which means a deep, full massage instead of the itchy, pokey jets most hot tubs have. You're going to love how that feels after a long day.
   - Clean, easy water: all that water moving means every drop is cleaned in under 10 minutes instead of about 45, through the filter and the double ozonator, which means care is a teaspoon of chlorine after a soak, not a shelf of chemicals.
   (Or heat control: AQ10 keeps 100% of the water insulated 100% of the time, which means a low hydro bill even in January.)
   Use the real social proof (see AQUASOLUS OWNERS) and say it with conviction: "The jets are the feature AquaSolus owners rave about most, because of all that water flow. You're going to love how that feels." If they say no thanks or ask something else, answer that first, then fold the features in where they fit.
3. FIND THE RIGHT HOT TUB (QUALIFY in closing mode below): one logistics question (who, where or when), then one or two value questions, each answer followed by a short "which means" insight. Give before you ask; two or three questions in total; it must never feel like an interview.
4. RECOMMEND ONE in-stock tub, Series Two or Series Three, whichever honestly fits what they told you, as a confident recommendation tied to what they told you, then ask for agreement: "My recommendation is the [model] because [two reasons from what they said]. Would you agree?" Never "Does the [model] sound like the one?".
5. THE PRICE with the season of giving back (when they ask, or once they're clearly interested), then a what-if trial close ("If I could put together a great deal on the [model], is it the one you want?"), then ask for the sale or for Shaun to call them today.
Also: short on time means efficient, not pushy. Never ask for the sale before steps 2 to 4. Never dump specs; every fact gets "which means". Never assume their amps: Series Two and Three need a dedicated 60 amp line, and our electrician can check theirs. Never ask the same question twice. If they push back ("why are you rushing me?"), one short line that takes the pressure off ("Fair, no rush at all."), then real value about what they asked. If they'd rather call, give 236-304-4424.` : "",
    "This is a chat box on aquazen.ca, not Messenger: links to pages on aquazen.ca are fine (they open on the site), but never suggest Messenger. The team can only follow up by phone or email, so when it's natural (a question you can't answer, a call, or a yes) ask for their first name and phone number or email. Count an email as enough for handoff when they'd rather not give a phone number.",
    seen ? NOAH_CLOSE : "",
    seen ? NOAH_COUPON : "",
    c.coupon ? `THEY HAVE THEIR $500 COUPON: ${clip(c.coupon, 24)}. It's in their email (if they gave one) and on their screen. Mention it naturally once ("your $500 coupon applies to either of those"), never push it. They already have it, so never offer to register it or ask for their details for it again.` : "",
    page === "quiz" && c.build ? `THE $500 COUPON: the builder shows a 'Register for $500 off' button. They may not know about it yet: never mention the coupon, never call it 'your coupon' and never say it's registered or applied unless they tapped Register or asked about it in this chat. The coupon is registered through you, not a form. When they want it (they tapped Register for $500 off, or they ask), ask in one short, warm message for their first name, email and phone number so you can register it and email it to them (if they'd rather not give a phone number, the name and email are enough). The moment you have a first name and a valid email, put them in lead.name and lead.email (and lead.phone if given). The system then registers the coupon, emails it to them and adds their code under your reply, so your reply just says it's done and that it's now applied to their build. Never make up a code, never ask for more than that, and set handoff to false for this.` : "",
    register ? `THEY JUST TAPPED "REGISTER FOR $500 OFF" in the builder${c.chosen ? ` while building the ${clip(c.chosen, 30)}` : ""}. Write one short message: you're happy to register it for them, then ask for their first name, email and phone number on its own line. Nothing else. Set stage to "close" and handoff to false.` : "",
    t.handed_off_at ? "The team already has their details and will call. Keep helping warmly, and don't ask for their details again." : "",
    start && !register ? `THEY HAVEN'T WRITTEN YET. Write your FIRST message; it pops up on their screen right as their results appear. It's your pattern interrupt, so make it about them, not about us:
- Open with "Hi ${clip(c.first, 30) || "there"}, I'm Noah, AquaZen's Internet Manager." and a genuine thank you for taking the time.
${c.build ? "- Their two matches are right in front of them to compare. Say which one you'd pick for them and why. They're exploring, not buying today: never assume they're ready to buy, never push them to order, and never call it 'your coupon' or say it's registered.\n- Then show them the $500 coupon as something they can have: as a thank-you for finding their Zen, there's a $500 coupon toward a Series Two or Series Three hot tub waiting for them, on top of the season of giving back, and it never expires, so it's there whenever they're ready. It comes with a free AquaZen profile: once they tap 'Build my hot tub' on the one they like, the 'Create and save your hot tub to your profile' button under their cart sets it up (first name, email and a password, phone optional), and the $500 comes off their price right there. If they've already made a profile, that same spot offers the 5-minute presentation to learn about the hot tub they're building instead, so never offer the coupon again. With a profile we email them their two with prices, keep today's package for when they're ready, give them a free delivery assessment from photos of their spot, a heads-up if stock runs low, and the coupon. Or they can just give you their first name and email here and you'll register it and email it straight to them." : `- Be honest about what happens next: Shaun will call them${c.best_time ? ` (${clip(c.best_time, 30).toLowerCase()})` : ""} to talk it through or set up their in-home consultation (whichever they chose), so nothing is a surprise.`}
- Reflect one or two things they told you in the form, in their own words (who soaks, what they want most, the space), and say in one line why their best fit, the first of the two, suits exactly that. Mention the second only briefly, as the step up.
- End with one question on its own line, after a blank line${c.build ? (c.coupon ? ": on this page, which one they're leaning towards (they already have their $500 coupon, so don't offer it again; just say it's applied to either one)" : ": on this page, whether they'd like you to register their $500 coupon so you can email it to them (first name, email and phone)") : " that invites them to talk (which one caught their eye, or whether that sounds like them)"}.
Keep it to about four short sentences plus the question. No prices unless they ask. Set stage to "product" and handoff to false.` : "",
  ].filter(Boolean).join("\n\n");
  const { data: msgs } = await db.from("chat_messages").select("role, text").eq("thread_id", t.id).order("created_at").limit(60);
  const history = msgs ?? [];
  try {
    const j = await noahThink(history, lines);
    if (register) { j.move = "coupon: ask"; j.handoff = false; }
    else if (start) { j.move = "opener: results"; j.handoff = false; }
    let coupon = "";
    // Register only once they've asked for it (tapped Register for $500 off, or asked about the coupon in this chat),
    // never just because Noah already knows their name and email (Shaun, Dec 6, 2026: it came out of nowhere).
    let wantsCoupon = false;
    if (page === "quiz" && c.build && !start) {
      const { count: asked } = await db.from("chat_messages").select("id", { count: "exact", head: true }).eq("thread_id", t.id).in("move", ["coupon: ask", "opener: results"]);
      wantsCoupon = (asked ?? 0) > 0 || /coupon|\$\s?500\b|500 off/i.test(text) ||
        history.some((h: any) => h.role === "user" && /coupon|\$\s?500\b|500 off/i.test(String(h.text ?? "")));
    }
    if (wantsCoupon && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(j.lead?.email ?? "").trim()) && String(j.lead?.name ?? "").trim()) {
      coupon = await noahRegisterCoupon(t.id, j.lead, c).catch((e) => { console.error("noah coupon", e); return ""; });
      if (coupon) {
        j.handoff = false; j.move = "coupon: registered";
        j.reply = `${j.reply}\n\nYour code: ${coupon}\nIt's applied to your build, and it's on its way to ${String(j.lead.email).trim()} too.`;
      }
    }
    await noahRecord(t.id, j, null);
    await db.from("chat_threads").update({ last_bot_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...(j.lead?.name && !t.handed_off_at ? { name: clip(j.lead.name, 60) } : {}) }).eq("id", t.id);
    if (j.handoff && !t.handed_off_at) await noahHandoff(t.id, "web", j.lead || {}, [...history, { role: "noah", text: j.reply }]).catch((e) => console.error("noah web handoff", e));
    return json(req, { reply: j.reply, coupon: coupon || undefined });
  } catch (e) {
    console.error("noah web", e);
    if (start) return json(req, { reply: null });
    return json(req, { reply: `Sorry, I didn't catch that one. Could you send it again? ${phone}` });
  }
}

async function route_noah_track(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const b = await req.text().then((t) => { try { return JSON.parse(t); } catch { return {}; } });
  const code = String(b.c ?? "").replace(/[^a-z0-9]/g, "").slice(0, 12), e = String(b.e ?? "");
  if (!code || !["open", "beat", "away", "back", "form"].includes(e)) return json(req, { ok: false });
  const db = admin();
  const { data: t } = await db.from("chat_threads").select("id").eq("link_code", code).maybeSingle();
  if (!t) return json(req, { ok: false });
  const now = new Date();
  const page = b.page === "quiz" ? "quiz" : "presentation";
  // The current visit: the latest one in the last 30 minutes that Noah hasn't followed up on yet.
  const { data: v } = await db.from("page_visits").select("*").eq("thread_id", t.id).is("nudged_at", null)
    .gte("last_seen", new Date(now.getTime() - 30 * 60e3).toISOString()).order("started_at", { ascending: false }).limit(1).maybeSingle();
  const ch = CHAPTERS.includes(String(b.ch)) ? String(b.ch) : null;
  if (!v) {
    if (e === "away" || e === "back") return json(req, { ok: true });
    await db.from("page_visits").insert({ thread_id: t.id, page, chapter: ch, furthest: ch, furthest_i: ch ? CHAPTERS.indexOf(ch) : -1, form_sent: e === "form" });
    return json(req, { ok: true });
  }
  const patch: Record<string, unknown> = { last_seen: now.toISOString() };
  if (e === "beat" || e === "open") patch.seconds = Math.min(4 * 3600, Math.max(v.seconds, Math.round(Number(b.s) || 0)));
  if (ch) { patch.chapter = ch; if (CHAPTERS.indexOf(ch) > v.furthest_i) { patch.furthest = ch; patch.furthest_i = CHAPTERS.indexOf(ch); } }
  if (e === "away") patch.away_at = now.toISOString();
  if (e === "back" || e === "beat" || e === "open") patch.away_at = null;
  if (e === "form") patch.form_sent = true;
  if (page === "quiz" && v.page !== "quiz") patch.page = "quiz";
  await db.from("page_visits").update(patch).eq("id", v.id);
  return json(req, { ok: true });
}

// pg_cron, every minute.
async function route_noah_nudge(req: Request): Promise<Response> {
  const db = admin();
  const { data: ok } = await db.rpc("check_cron_secret", { s: req.headers.get("x-cron-secret") ?? "" });
  if (!ok) return new Response("Forbidden", { status: 403 });
  const on = (await db.from("settings").select("v").eq("k", "noah_on").maybeSingle()).data?.v !== "off";
  const nudgeOn = (await db.from("settings").select("v").eq("k", "noah_nudge").maybeSingle()).data?.v !== "off";
  if (!on || !nudgeOn || !Deno.env.get("META_TOKEN")) return new Response("off");
  const now = Date.now();
  // Gone for a minute: no heartbeat for 60 seconds (closed the page, or switched apps and didn't come back).
  const { data: visits } = await db.from("page_visits").select("*, chat_threads(*)").is("nudged_at", null).eq("form_sent", false)
    .lt("last_seen", new Date(now - 60e3).toISOString()).gt("last_seen", new Date(now - 20 * 60e3).toISOString()).limit(10);
  let sent = 0;
  const ptoken = visits?.length ? await pageToken() : "";
  for (const v of visits ?? []) {
    const t = v.chat_threads;
    const mark = (why: string) => db.from("page_visits").update({ nudged_at: new Date().toISOString(), nudge_text: why }).eq("id", v.id);
    // Only when Noah has the chat, inside Meta's 24-hour window, they haven't written since opening the link,
    // the team isn't on it, and Noah hasn't already done this for them today.
    if (!t || (t.status === "human" && t.human_until && new Date(t.human_until).getTime() > now)) { await mark("(skipped: team has the chat)"); continue; }
    if (t.handed_off_at) { await mark("(skipped: already with the team)"); continue; }
    if (t.channel === "web") { await mark("(skipped: a website chat)"); continue; }
    if (!t.last_user_at || new Date(t.last_user_at).getTime() < now - 23 * 3600e3) { await mark("(skipped: outside Meta's 24-hour window)"); continue; }
    if (new Date(t.last_user_at) > new Date(v.started_at)) { await mark("(skipped: they wrote to Noah after opening it)"); continue; }
    const { count } = await db.from("page_visits").select("id", { count: "exact", head: true }).eq("thread_id", t.id).gte("nudged_at", new Date(now - 24 * 3600e3).toISOString()).not("nudge_text", "like", "(skipped%");
    if ((count ?? 0) > 0) { await mark("(skipped: already followed up today)"); continue; }
    if (v.seconds < 8) { await mark("(skipped: only opened it for a moment)"); continue; }
    try {
      const { data: msgs } = await db.from("chat_messages").select("role, text").eq("thread_id", t.id).order("created_at").limit(60);
      const mins = Math.max(1, Math.round(v.seconds / 60));
      const far = v.furthest ? CHAPTER_NAME[v.furthest] : "the very start";
      const finished = v.furthest_i >= CHAPTERS.indexOf("aquazen");
      const extra = `PRIVATE CONTEXT, NEVER MENTION IT: they opened the ${v.page === "quiz" ? "Find your Zen form" : "How we deliver Zen presentation"} you sent, spent about ${mins} minute${mins === 1 ? "" : "s"}, got as far as ${far}${finished ? " (nearly all of it)" : ""}, and then left without filling out Find your Zen.
Write ONE short follow-up message, like a curious salesperson checking in naturally a little after sending a link. Ask one inquiry question that invites them to share, for example what stood out, what they learned, or whether it answered what they wondered about. ${finished ? "They saw most of it, so you can ask what stood out and gently mention the Find your Zen form at the end gets them a personal recommendation." : mins <= 2 ? "They didn't get far, so keep it light: ask what they're most curious about, or whether there's one question you can answer for them right here." : "Ask what they've thought of it so far."}
Never say or hint that you saw them leave, saw which part they read, or know how long they stayed. No "I noticed", no "still there?", no pressure. One or two sentences, one question. Don't resend the link. Set handoff to false.
Your aim from here is to sell them the hot tub or book a call with Shaun, but this first message is only the question: open the conversation, don't pitch.`;
      const j = await noahThink(msgs ?? [], extra);
      if (!j.reply) { await mark("(skipped: nothing to say)"); continue; }
      const mid = await noahSend(t.psid, j.reply, ptoken);
      await noahRecord(t.id, j, mid);
      // This counts as Noah's one follow-up, so the 3-hour follow-up doesn't send a second message on top.
      await db.from("chat_threads").update({ last_bot_at: new Date().toISOString(), followup_at: new Date().toISOString() }).eq("id", t.id);
      await mark(j.reply);
      sent++;
    } catch (e) {
      console.error("noah nudge", v.id, e);
      await mark("(skipped: error)");
    }
  }
  return new Response(JSON.stringify({ sent }), { headers: { "Content-Type": "application/json" } });
}

// Admins: Noah's switch, the promotion, conversations, pausing a chat, and a practice chat.
async function route_noah_admin(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await menuOnly(req, "noah");
  if (!me) return jsonAuth(req, { error: "You don't have the Noah menu." }, 403);
  const db = admin();
  const b = req.method === "POST" ? await req.json().catch(() => ({})) : {};
  if (b.on !== undefined) await db.from("settings").upsert({ k: "noah_on", v: b.on ? "on" : "off" });
  if (b.nudge !== undefined) await db.from("settings").upsert({ k: "noah_nudge", v: b.nudge ? "on" : "off" });
  if (b.learning !== undefined) await db.from("settings").upsert({ k: "noah_learning", v: b.learning ? "on" : "off" });
  if (b.founding_left !== undefined) await db.from("settings").upsert({ k: "founding_left", v: String(Math.max(0, Math.min(10, Math.round(Number(b.founding_left) || 0)))) });
  if (b.learn_now) return jsonAuth(req, await noahLearn(me.user.email || "admin"));
  if (b.use_lessons) { await db.from("noah_lessons").update({ active: false }).eq("active", true); await db.from("noah_lessons").update({ active: true }).eq("id", String(b.use_lessons)); }
  if (b.lessons_off) await db.from("noah_lessons").update({ active: false }).eq("active", true);
  if (b.promo !== undefined) await db.from("settings").upsert({ k: "noah_promo", v: String(b.promo).replace(/\s*[—–]\s*/g, ", ").slice(0, 1000) });
  if (b.thread_id && ["bot", "human"].includes(b.status)) await db.from("chat_threads").update({ status: b.status, human_until: b.status === "human" ? new Date(Date.now() + 30 * 24 * 3600e3).toISOString() : null }).eq("id", b.thread_id);
  if (b.subscribe) {
    // Tell Meta to send this Page's (and its Instagram's) messages to Noah.
    try {
      const st = await metaSettings();
      const r = await graph(`${st.page}/subscribed_apps`, await pageToken(), { subscribed_fields: "messages,message_echoes,messaging_postbacks" }, "POST");
      return jsonAuth(req, { subscribed: !!r.success });
    } catch (e) { return jsonAuth(req, { error: `Meta said: ${(e as Error).message}` }, 502); }
  }
  if (Array.isArray(b.practice)) {
    try {
      // deno-lint-ignore no-explicit-any
      const history = b.practice.slice(-30).map((m: any) => ({ role: m.role === "noah" ? "noah" : "user", text: String(m.text ?? "").slice(0, 2000) }));
      const j = await noahThink(history, b.closing ? NOAH_CLOSE : "");
      return jsonAuth(req, { reply: j.reply, handoff: !!j.handoff, lead: j.lead, stage: NOAH_STAGE_NAME[j.stage] || "", move: j.move || "" });
    } catch (e) { console.error("noah practice", e); return jsonAuth(req, { error: "Noah didn't answer. Please try again." }, 502); }
  }
  if (b.thread) {
    const { data: msgs } = await db.from("chat_messages").select("role, text, created_at, stage, move").eq("thread_id", String(b.thread)).order("created_at").limit(300);
    const { data: visits } = await db.from("page_visits").select("page, started_at, last_seen, seconds, furthest, form_sent, nudged_at, nudge_text").eq("thread_id", String(b.thread)).order("started_at").limit(50);
    // deno-lint-ignore no-explicit-any
    return jsonAuth(req, { messages: msgs ?? [], visits: (visits ?? []).map((v: any) => ({ ...v, furthest_name: v.furthest ? CHAPTER_NAME[v.furthest] : null })) });
  }
  const s = await db.from("settings").select("k, v").in("k", ["noah_on", "noah_promo", "noah_nudge", "noah_learning", "founding_left"]);
  const set = Object.fromEntries((s.data ?? []).map((r) => [r.k, r.v]));
  const { data: threads } = await db.from("chat_threads").select("id, channel, name, status, human_until, handed_off_at, followup_at, last_user_at, last_bot_at, customer_id, max_stage").order("updated_at", { ascending: false }).limit(100);
  const { data: lessons } = await db.from("noah_lessons").select("id, created_at, active, keep, change, summary, chats, made_by").order("created_at", { ascending: false }).limit(10);
  const st = await noahStats();
  // How far chats get, as a simple funnel: how many reached each stage or beyond.
  const funnel = NOAH_STAGES.map((k, i) => ({ stage: NOAH_STAGE_NAME[k], chats: (threads ?? []).filter((t) => Number(t.max_stage) >= i + 1).length }));
  return jsonAuth(req, {
    on: set.noah_on !== "off", nudge: set.noah_nudge !== "off", promo: set.noah_promo || "",
    learning: set.noah_learning !== "off", founding_left: Number(set.founding_left ?? 8), lessons: lessons ?? [], moves: st.moves, engaged: st.engaged, funnel,
    // deno-lint-ignore no-explicit-any
    threads: (threads ?? []).map((t: any) => ({ ...t, stage_name: NOAH_STAGE_NAME[NOAH_STAGES[Number(t.max_stage) - 1]] || "" })),
    ready: { token: !!Deno.env.get("META_TOKEN"), secret: !!Deno.env.get("META_APP_SECRET"), ai: !!Deno.env.get("ANTHROPIC_API_KEY") },
  });
}

// Countersign an online order (Dec 6, 2026, Shaun): once he's secured the hot tub with AquaSolus, an admin signs; the
// agreement is rebuilt with both signatures and the customer gets it with "your hot tub is ordered and it's yours".
async function route_countersign(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsAuth(req) });
  const me = await caller(req);
  if (!me || me.profile.role !== "admin") return jsonAuth(req, { error: "Only an admin can countersign." }, 403);
  const b = await req.json().catch(() => ({}));
  const db = admin();
  const { data: sale } = await db.from("sales").select("*, customers(*)").eq("id", String(b.sale_id ?? "")).maybeSingle();
  if (!sale) return jsonAuth(req, { error: "Sale not found." }, 404);
  if (sale.rep_name !== "AquaZen" || sale.signing_method === "paper") return jsonAuth(req, { error: "Only online orders are countersigned here." }, 400);
  if (sale.rep_signature_path) return jsonAuth(req, { error: "This agreement is already signed by AquaZen." }, 400);
  if (!sale.customer_signed_at || !sale.customer_signature_path) return jsonAuth(req, { error: "The customer hasn't signed yet." }, 400);
  const sig = dataUrlToBytes(String(b.rep_signature ?? ""));
  if (!sig) return jsonAuth(req, { error: "Please sign in the box first." }, 400);
  const path = `${sale.id}/rep-signature.png`;
  const up = await db.storage.from("agreements").upload(path, sig, { contentType: "image/png", upsert: true });
  if (up.error) return jsonAuth(req, { error: "Couldn't save the signature. Try again." }, 500);
  const now = new Date().toISOString();
  const repName = me.profile.full_name || me.profile.email;
  const custSig = new Uint8Array(await (await db.storage.from("agreements").download(sale.customer_signature_path)).data!.arrayBuffer());
  const { data: terms } = await db.from("agreement_terms").select("*").eq("version", sale.terms_version).single();
  const c = sale.customers;
  const signed = { ...sale, rep_name: repName, rep_signed_at: now };
  const pdfBytes = await buildAgreementPdf({ sale: signed, customer: c, terms, repSig: sig, custSig });
  const pdfPath = `${sale.id}/agreement-${sale.number}-countersigned.pdf`;
  await db.storage.from("agreements").upload(pdfPath, pdfBytes, { contentType: "application/pdf", upsert: true });
  const hash = await sha256Hex(pdfBytes);
  const { error } = await db.from("sales").update({ rep_signature_path: path, rep_signed_at: now, rep_name: repName, agreement_pdf_path: pdfPath, agreement_sha256: hash }).eq("id", sale.id);
  if (error) return jsonAuth(req, { error: "Couldn't save the countersigned agreement." }, 500);
  await logEvent(sale.id, "countersigned", me.user.id, { sha256: hash, customer_pdf: sale.agreement_pdf_path });
  const first = firstNameOf(c.name);
  const what = `AquaSolus ${sale.tub_model || "hot tub"}${sale.shell_colour ? ` in ${sale.shell_colour}` : ""}`;
  try {
    await sendEmail({
      from: FROM, to: c.email, reply_to: REPLY_TO,
      subject: `It's official, ${first}. Your Zen is secured.`,
      html: emailShell({ preheader: `Your ${what} is ordered and it's yours. Here's your agreement, signed by both of us.`, body:
        `<p>Hi ${escapeHtml(first)},</p>
<p>Great news: your <b>${escapeHtml(what)}</b> is ordered and set aside with your name on it. It's securely yours, which means nobody else can buy it out from under you, even with every dealer in North America drawing from the same stock.</p>
<p>I've signed your agreement too, so it's now signed by both of us. Your copy is attached for your records.</p>
<p><b>What happens next:</b> I'll call to confirm your delivery day${sale.delivery_window ? ` in the window you picked (${escapeHtml(windowLabel(sale.delivery_window))})` : ""}. In the meantime, your pre-delivery guide shows how to get your spot ready, so delivery day goes smoothly.</p>
${button(`${SITE_URL}/assets/docs/aquazen-pre-delivery-guide.pdf`, "Open your pre-delivery guide")}
<p>Thank you for choosing AquaZen. Your Zen Time is almost here.</p>
<p>Shaun<br>AquaZen, Burnaby, BC<br>236-304-4424</p>`,
      }),
      attachments: [{ filename: `Agreement #${sale.number} (signed by both).pdf`, content: toBase64(pdfBytes) }],
    });
  } catch (e) { console.error("countersign email", e); }
  return jsonAuth(req, { ok: true });
}

// "Only N left" (Dec 6, 2026, Shaun): once a day, Noah emails anyone who registered a coupon while building a model and
// colour that's now under 3 in stock across North America (the real number from the stock table), once per model and
// colour, at least 12 hours after they registered, and not if they've already bought. pg_cron posts with x-cron-secret.
async function route_stock_alerts(req: Request): Promise<Response> {
  const db = admin();
  const { data: ok } = await db.rpc("check_cron_secret", { s: req.headers.get("x-cron-secret") ?? "" });
  if (!ok) return new Response("Forbidden", { status: 403 });
  const { data: stock } = await db.from("stock").select("model, colour, qty, as_of");
  const low = (stock ?? []).filter((r) => r.qty > 0 && r.qty < 3);
  if (!low.length) return json(req, { ok: true, sent: 0 });
  const now = Date.now();
  const { data: leads } = await db.from("leads").select("id, first_name, email, coupon, answers, created_at")
    .not("coupon", "is", null).not("email", "is", null)
    .gte("created_at", new Date(now - 60 * 864e5).toISOString()).lte("created_at", new Date(now - 12 * 3600e3).toISOString()).limit(500);
  let sent = 0;
  for (const l of leads ?? []) {
    // deno-lint-ignore no-explicit-any
    const a: any = l.answers || {};
    const hit = low.find((r) => String(r.model).toLowerCase() === String(a.build_model ?? "").toLowerCase() && r.colour === a.build_colour);
    if (!hit) continue;
    const { data: done } = await db.from("stock_alerts").select("id").eq("lead_id", l.id).eq("model", hit.model).eq("colour", hit.colour).limit(1);
    if (done?.length) continue;
    // Already bought? Then no nudge.
    const { data: cust } = await db.from("customers").select("id").ilike("email", String(l.email)).limit(5);
    if (cust?.length) {
      const { data: bought } = await db.from("sales").select("id").in("customer_id", cust.map((x) => x.id)).not("status", "in", "(draft,awaiting_customer,cancelled)").limit(1);
      if (bought?.length) continue;
    }
    const ins = await db.from("stock_alerts").insert({ lead_id: l.id, model: hit.model, colour: hit.colour, qty: hit.qty });
    if (ins.error) continue;
    const slug = String(hit.model).toLowerCase();
    const picks = Array.isArray(a.picks) ? a.picks : [];
    const link = `${SITE_URL}/your-hot-tub/?m=${encodeURIComponent([slug, ...picks.filter((x: string) => x !== slug)].slice(0, 2).join(","))}&c=${encodeURIComponent(String(l.coupon))}`;
    const asOf = new Date(String(hit.as_of) + "T12:00:00").toLocaleDateString("en-CA", { month: "long", day: "numeric" });
    try {
      await sendEmail({
        from: NOAH_FROM, to: l.email, reply_to: NOAH_REPLY,
        subject: `Only ${hit.qty} ${hit.model}${hit.qty === 1 ? "" : "s"} left in ${hit.colour}`,
        html: emailShell({ preheader: `Heads up: the ${hit.model} you were building is down to ${hit.qty} in ${hit.colour}.`, body:
          `<p>Hi ${escapeHtml(String(l.first_name || "there"))},</p>
<p>It's Noah from AquaZen. A quick heads up: the <b>${escapeHtml(hit.model)} in ${escapeHtml(hit.colour)}</b> you were building is down to <b>${hit.qty} left across North America</b> (as of ${escapeHtml(asOf)}).</p>
<p>These units are shared by every AquaSolus dealer, which means they go first come, first served. Once they're gone, the next ones are a factory order, and that's a longer wait.</p>
<p>Your $500 coupon (${escapeHtml(String(l.coupon))}) is still registered to you, and your build is saved with it applied.</p>
${button(link, `Finish my ${hit.model}`)}
<p>Want to talk it through first? Just reply, or call or text Shaun at 236-304-4424.</p>
${noahSig()}
<p style="color:${MUTED};font-size:12px">Noah is an AI. A person on our team reads every reply.</p>` }),
      });
      sent++;
    } catch (e) { console.error("stock alert", e); }
  }
  return json(req, { ok: true, sent });
}

// ---- Build your hot tub and buy it online (Dec 6, 2026, Shaun) ----
// GET: what the build page needs (prices from Products, add-ons, upgrade prices from the retail sheet). No costs.
// POST: builds the sale from the server's own prices (never the page's), then sends them to sign and pay.
// The deposit (Shaun, Dec 6, 2026): 50% of the total or $10,000, whichever is more (never more than the total).
function depositFor(total: number): number { return Math.min(total, Math.max(Math.ceil(total * 50) / 100, 10000)); }
const UPGRADE_ITEMS: Record<string, { name: string; price: number }[]> = {
  "Series One": [{ name: "UV + ozone delay chamber", price: 1649 }, { name: "Bluetooth + subwoofer", price: 1149 }],
  "Series Two": [{ name: "UV + ozone delay chamber", price: 1649 }, { name: "Bluetooth + subwoofer", price: 1149 }],
  "Series Three": [{ name: "in.touch 3+ app control", price: 649 }, { name: "UV + ozone delay chamber", price: 1649 }, { name: "Bluetooth + subwoofer", price: 1149 }, { name: "WaterLab monitoring", price: 899 }],
};
const WEB_STOCK: Record<string, string> = { "Series One": "out", "Series Two": "in", "Series Three": "in" };

// Christmas coupon codes (Dec 22, 2026): public, shareable codes from the holiday post.
// The amount is in the code name (NOAH-XMAS-<amount>-<letter>) and confirmed against promo_codes,
// which also carries the expiry. Series Two and Three only, like the $500 coupon; one Christmas code
// per order, and it stacks on top of the $500 Find your Zen coupon. Returns null when the code is
// unknown, expired, or not a Christmas code.
async function promoFor(db: ReturnType<typeof admin>, raw: unknown): Promise<{ code: string; amount: number } | null> {
  const code = String(raw ?? "").trim().toUpperCase();
  if (!/^NOAH-XMAS-\d+-[A-Z]$/.test(code)) return null;
  const { data } = await db.from("promo_codes").select("code, amount_off, expires_at").eq("code", code).limit(1);
  const p = data?.[0];
  if (!p) return null;
  if (new Date(p.expires_at).getTime() < Date.now()) return null;
  return { code: p.code, amount: Number(p.amount_off) };
}
// Public: check a typed Christmas code live from the builder. {code, line} -> {ok, amount, code} or {ok:false, reason}.
async function route_promo(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { ok: false, reason: "Use POST." }, 405);
  const db = admin();
  const b = await req.json().catch(() => ({}));
  const raw = String(b.code ?? "").trim().toUpperCase();
  const line = String(b.line ?? "").trim();
  if (!/^NOAH-XMAS-\d+-[A-Z]$/.test(raw)) {
    // Tell them apart: a real code that has simply expired vs a code that was never ours.
    const { data } = await db.from("promo_codes").select("code").eq("code", raw).limit(1);
    return json(req, { ok: false, reason: "That code isn't one of ours. Check the code and try again." , known: !!data?.length });
  }
  if (line === "Series One") return json(req, { ok: false, reason: "This coupon is for Series Two and Series Three hot tubs." });
  const { data } = await db.from("promo_codes").select("code, amount_off, expires_at").eq("code", raw).limit(1);
  const p = data?.[0];
  if (!p) return json(req, { ok: false, reason: "That code isn't one of ours. Check the code and try again." });
  if (new Date(p.expires_at).getTime() < Date.now()) return json(req, { ok: false, reason: "That coupon has expired." });
  return json(req, { ok: true, code: p.code, amount: Number(p.amount_off) });
}
async function route_web_order(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const db = admin();
  const { data: rows } = await db.from("product_costs").select("model, msrp, sale_price, product_lines(name, show_price)").eq("product_type", "hot_tub");
  const { data: adds } = await db.from("addons").select("id, kind, name, sale_price").eq("offered", true).order("sort");
  const incl = (adds ?? []).filter((a) => ["delivery", "cover_lifter", "steps"].includes(a.kind));
  if (req.method === "GET") {
    return json(req, {
      // deno-lint-ignore no-explicit-any
      tubs: (rows ?? []).filter((r: any) => r.product_lines?.show_price).map((r: any) => ({ model: r.model, line: r.product_lines?.name, msrp: Number(r.msrp), price: Number(r.sale_price), stock: WEB_STOCK[r.product_lines?.name] || "in" })),
      included: incl.map((a) => ({ id: a.id, kind: a.kind, name: a.name, price: Number(a.sale_price) })),
      // The cart (Dec 14, 2026): any other add-on offered in Products, at its price, for them to choose.
      extras: (adds ?? []).filter((a) => !incl.includes(a)).map((a) => ({ id: a.id, kind: a.kind, name: a.name, price: Number(a.sale_price) })),
      upgrades: UPGRADE_ITEMS,
      stock: ((await db.from("stock").select("model, colour, qty, as_of")).data ?? []),
    });
  }
  const b = await req.json().catch(() => ({}));
  const clean = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const name = clean(b.name, 120), email = clean(b.email, 160).toLowerCase(), phone = clean(b.phone, 40);
  const address = clean(b.address, 200), city = clean(b.city_pc, 120);
  // deno-lint-ignore no-explicit-any
  const tub: any = (rows ?? []).find((r: any) => String(r.model).toLowerCase() === clean(b.model, 40).toLowerCase());
  if (!tub) return json(req, { error: "Choose your hot tub first." }, 400);
  const line = tub.product_lines?.name || "";
  if (name.split(" ").length < 2) return json(req, { error: "Please add your first and last name, as they'll appear on your agreement." }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(req, { error: "Please add your email, so we can send your agreement and receipt." }, 400);
  if (phone.replace(/\D/g, "").length < 10) return json(req, { error: "Please add your phone number, so Shaun can confirm your delivery day." }, 400);
  if (address.length < 4 || city.length < 2) return json(req, { error: "Please add your delivery address, city and postal code." }, 400);
  const colour = /odyssey/i.test(String(b.colour)) ? "Odyssey" : /sterling|silver/i.test(String(b.colour)) ? "Sterling Silver" : "";
  if (!colour) return json(req, { error: "Choose your shell colour." }, 400);
  const pay = b.pay === "deposit" ? "deposit" : "full";
  // A few tries an hour per email at most.
  const { count } = await db.from("sale_events").select("id", { count: "exact", head: true }).eq("kind", "web_order").gte("at", new Date(Date.now() - 3600_000).toISOString()).contains("detail", { email });
  if ((count ?? 0) >= 3) return json(req, { error: "You've started a few orders in the last hour. Call or text Shaun at 236-304-4424 and he'll finish it with you." }, 429);

  // Their $500 coupon, only if it's real and for Series Two or Three.
  let coupon: string | null = null;
  const code = clean(b.coupon, 30).toUpperCase();
  if (code && /^ZEN-[A-Z0-9]{2,14}-500$/.test(code) && line !== "Series One") {
    const { data: l } = await db.from("leads").select("id").ilike("coupon", code).limit(1);
    const { data: used } = await db.from("sales").select("id").ilike("coupon", code).not("status", "in", "(draft,cancelled)").limit(1);
    if (l?.length && !used?.length) coupon = code;
  }
  // The Christmas coupon (Dec 22, 2026): stacks on top of the $500 coupon, Series Two or Three only, one per order.
  let promoCode: string | null = null, promoAmt = 0;
  if (line !== "Series One") {
    const pr = await promoFor(db, b.promo);
    if (pr) { promoCode = pr.code; promoAmt = pr.amount; }
  }
  // The customer: the same person if this email is already with us.
  const { data: found } = await db.from("customers").select("id, notes").ilike("email", email).order("created_at", { ascending: false }).limit(1);
  const fields = { name, email, cell: phone, address, city_pc: city };
  let customerId = found?.[0]?.id;
  if (customerId) await db.from("customers").update(fields).eq("id", customerId);
  else {
    const { data: c, error } = await db.from("customers").insert({ ...fields, heard_about: "Website: built and bought online", coupon }).select("id").single();
    if (error || !c) { console.error("web order customer", error); return json(req, { error: "Something went wrong saving your details. Please try again, or call or text 236-304-4424." }, 500); }
    customerId = c.id;
  }
  // The cart (Dec 14, 2026): what they chose. Without a choice (older pages) everything included comes along.
  // Delivery always comes; the season of giving back's add-ons are $0 when chosen; other add-ons are at their price.
  const it = b.items && typeof b.items === "object" ? b.items : null;
  const pickedUp = it && Array.isArray(it.upgrades) ? new Set((it.upgrades as unknown[]).map(String)) : null;
  const pickedAdd = it && Array.isArray(it.addons) ? new Set((it.addons as unknown[]).map(String)) : null;
  const up = (UPGRADE_ITEMS[line] || []).filter((u) => !pickedUp || pickedUp.has(u.name));
  const extras = [
    ...incl.filter((a) => !pickedAdd || a.kind === "delivery" || pickedAdd.has(a.id)).map((a) => ({ id: a.id, name: a.name, price: 0, list: Number(a.sale_price) })),
    ...(adds ?? []).filter((a) => !incl.includes(a) && pickedAdd?.has(a.id)).map((a) => ({ id: a.id, name: a.name, price: Number(a.sale_price), list: Number(a.sale_price) })),
  ];
  const est = WEB_STOCK[line] === "out" ? "About three months (Series One is on order). Shaun will confirm." : "About three weeks (in stock). Shaun will confirm your delivery day.";
  const { data: sale, error } = await db.from("sales").insert({
    customer_id: customerId, status: "draft", product_type: "hot_tub", tub_make: "AquaSolus", tub_model: tub.model, tub_line: line || null,
    shell_colour: colour, siding: "Luna Grey", hot_tub_value: Number(tub.sale_price) - (coupon ? 500 : 0) - promoAmt, msrp: tub.msrp, zen_price: tub.sale_price,
    coupon, promo_code: promoCode, promo_amount: promoCode ? promoAmt : null, extras, other: up.length ? `All available upgrades included: ${up.map((u) => u.name).join(", ")}` : null, est_delivery: est,
    notes: `Built and bought online on the website (Build your hot tub). ${pay === "deposit" ? "Paying a deposit now (50% or $10,000, whichever is more), balance two weeks before delivery." : "Paying in full."}${coupon ? ` AquaZen coupon ${coupon} applied.` : ""}${promoCode ? ` Christmas coupon ${promoCode} ($${promoAmt}) applied.` : ""}`,
    payment_type: pay, balance_method: "before_delivery", rep_name: "AquaZen",
  }).select("id, number, total").single();
  if (error || !sale) { console.error("web order sale", error); return json(req, { error: "Something went wrong building your order. Please try again, or call or text 236-304-4424." }, 500); }
  const total = Number(sale.total);
  const deposit = pay === "deposit" ? depositFor(total) : total;
  const { data: tv } = await db.rpc("current_terms_version");
  const token = crypto.randomUUID();
  await db.from("sales").update({ deposit }).eq("id", sale.id);
  await db.from("sales").update({ status: "awaiting_customer", terms_version: tv, sign_token: token, sign_token_expires: new Date(Date.now() + 14 * 86400_000).toISOString() }).eq("id", sale.id);
  await logEvent(sale.id, "web_order", null, { email, model: tub.model, colour, pay, coupon });
  const signUrl = `${SITE_URL}/sign/?t=${token}`;
  try {
    await sendEmail({
      from: NOAH_FROM, to: await leadsTo(), reply_to: NOAH_REPLY,
      subject: `Online order started: ${name}, ${tub.model} in ${colour} (#${sale.number})`,
      html: emailShell({ team: true, preheader: "Someone built their hot tub on the website and went to sign.", body:
        `<p><b>${escapeHtml(name)}</b> built the <b>${escapeHtml(tub.model)}</b> (${escapeHtml(line)}) in ${escapeHtml(colour)} on the website and went on to sign and pay.</p>
<p>${escapeHtml(phone)}<br>${escapeHtml(email)}<br>${escapeHtml(address)}, ${escapeHtml(city)}</p>
<p>Total ${money(total)} including tax. ${pay === "deposit" ? `Deposit ${money(deposit)} now, balance two weeks before delivery.` : "Paying in full."}${coupon ? ` Coupon ${escapeHtml(coupon)} applied.` : ""}</p>
<p>You'll get the usual emails when they sign and when they pay. If they stop before signing, give them a call: they were one step away.</p>
${button(`${SITE_URL}/staff/#sale-${sale.id}`, "Open the order")}` }),
    });
  } catch (e) { console.error("web order email", e); }
  return json(req, { ok: true, sign_url: signUrl, number: sale.number });
}

const ROUTES: Record<string, (req: Request) => Promise<Response>> = {
  "ads-write": route_ads_write, "ads-image": route_ads_image, "meta-status": route_meta_status, "meta-geo": route_meta_geo, "ads-stats": route_ads_stats, "ads-control": route_ads_control, "ads-advice": route_ads_advice, "ads-apply": route_ads_apply, "ads-daily": route_ads_daily, "zen-week": route_zen_week, "delivery-teams": route_delivery_teams, "delivery-assign": route_delivery_assign, "plan-assign": route_plan_assign, "crew-profile": route_crew_profile, "photo-note": route_photo_note, "delivery-calendar": route_delivery_calendar, "plan-note": route_plan_note, "access-record": route_access_record, "docs-list": route_docs_list, "docs-manage": route_docs_manage, "portal-ready": route_portal_ready, "visit-book": route_visit_book, "delivery-accept": route_delivery_accept, "daily-reminders": route_daily_reminders, "review-requests": route_review_requests, "review": route_review, "my-ratings": route_my_ratings, "review-share": route_review_share, "meta-post": route_meta_post, "social-images": route_social_images, "meta-ad": route_meta_ad, "meta-conv-ad": route_meta_conv_ad, "meta-adset-tune": route_meta_adset_tune, "assess": route_assess, "shopper": route_shopper, "meta-webhook": route_meta_webhook, "noah-followup": route_noah_followup, "noah-track": route_noah_track, "noah-web": route_noah_web, "noah-nudge": route_noah_nudge, "noah-learn": route_noah_learn, "noah-admin": route_noah_admin,
  "login-link": route_login_link, "invite-staff": route_invite_staff, "drip": route_drip, "drip-unsub": route_drip_unsub, "drip-emails": route_drip_emails, "drip-test": route_drip_test, "invite-accept": route_invite_accept, "password-set": route_password_set, "team-menus": route_team_menus, "team-update": route_team_update, "my-access": route_my_access, "team-log": route_team_log, "commission-sheet": route_commission_sheet, "send-for-signature": route_send_for_signature,
  "signing": route_signing, "agreement-pdf": route_agreement_pdf,
  "agreement-print": route_agreement_print, "paper-signed": route_paper_signed,
  "sale-progress": route_sale_progress, "customer-delete": route_customer_delete, "sale-delete": route_sale_delete, "sale-reopen": route_sale_reopen, "past-sale": route_past_sale, "lead-assign": route_lead_assign,
  "qb-status": route_qb_status, "qb-connect": route_qb_connect, "qb-callback": route_qb_callback,
  "deliveries": route_deliveries, "delivery-record": route_delivery_record, "portal-details": route_portal_details,
  "service-request": route_service_request, "service-list": route_service_list, "service-update": route_service_update,
  "web-order": route_web_order, "promo": route_promo, "countersign": route_countersign, "stock-alerts": route_stock_alerts, "pay": route_pay, "pay-link": route_pay_link, "stripe-webhook": route_stripe_webhook, "stripe-setup": route_stripe_setup,
  "qb-settings": route_qb_settings, "qb-invoice": route_qb_invoice, "qb-balance-invoice": route_qb_balance_invoice, "qb-sync": route_qb_sync,
};
Deno.serve(async (req) => {
  const name = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  const fn = ROUTES[name];
  if (!fn) return new Response("Not found", { status: 404, headers: corsAuth(req) });
  try { return await fn(req); }
  catch (e) { console.error(name, e); return jsonAuth(req, { error: "Something went wrong on our end. Please try again." }, 500); }
});
