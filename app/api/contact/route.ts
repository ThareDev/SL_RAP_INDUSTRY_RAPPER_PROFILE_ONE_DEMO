import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";
import Joi from "joi";
import { createLimiter } from "@/app/lib/rate-limit";

export const runtime = "nodejs";

// ── Config ────────────────────────────────────────────────────────────────────
const MAX_BODY_BYTES = 10_000;

const ALLOWED_ORIGINS = [
  ...(process.env.ALLOWED_ORIGINS ?? "https://lilromepraba.com,https://www.lilromepraba.com")
    .split(",")
    .map((o) => o.trim()),
  ...(process.env.NODE_ENV !== "production" ? ["http://localhost:3000", "http://10.106.168.101:3000"] : []),
];

const isDev = process.env.NODE_ENV !== "production";

const ipLimiter = createLimiter("contact-ip", isDev ? 100 : 5, 10 * 60);
const emailLimiter = createLimiter("contact-email", isDev ? 100 : 2, 60 * 60);
const globalLimiter = createLimiter("contact-global", isDev ? 1000 : 100, 24 * 60 * 60);

// ── Validation ────────────────────────────────────────────────────────────────
interface ContactData {
  name: string;
  email: string;
  mobile: string;
  description: string;
  captchaToken: string;
  website?: string;
}

const schema = Joi.object<ContactData>({
  name: Joi.string()
    .trim()
    .min(2)
    .max(80)
    .pattern(/^[\p{L}\p{M} .'-]+$/u) // letters (incl. Sinhala/Tamil), spaces, . ' -  — no newlines
    .required(),
  email: Joi.string().trim().lowercase().max(254).email().required(),
  mobile: Joi.string()
    .trim()
    .pattern(/^\+?[0-9 ()-]{7,20}$/)
    .required(),
  description: Joi.string().trim().min(10).max(2000).required(),
  captchaToken: Joi.string().min(10).max(4096).required(),
  website: Joi.string().allow("").max(200).optional(), // honeypot
}).options({ abortEarly: false, stripUnknown: true });

// ── Helpers ───────────────────────────────────────────────────────────────────
function respond(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function getClientIp(req: NextRequest): string {
  return (
    req.headers.get("x-real-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    "unknown"
  );
}

async function verifyRecaptcha(token: string, ip: string): Promise<boolean> {
  const secret = process.env.RECAPTCHA_SECRET_KEY;
  if (!secret) {
    // Fail closed in production, allow skipping while developing locally
    if (process.env.NODE_ENV === "production") {
      console.error("[contact] RECAPTCHA_SECRET_KEY is not set");
      return false;
    }
    return true;
  }

  const res = await fetch("https://www.google.com/recaptcha/api/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret, response: token, remoteip: ip }),
    signal: AbortSignal.timeout(5000),
  });
  const data = (await res.json()) as {
    success?: boolean;
    score?: number;
    action?: string;
  };
  // v3 returns a 0.0–1.0 score (1.0 = very likely human)
  return data.success === true && data.action === "contact" && (data.score ?? 0) >= 0.5;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ── Email templates ───────────────────────────────────────────────────────────
const baseCss = `
  body  { margin: 0; padding: 0; background: #0a0a0a; font-family: 'Helvetica Neue', Arial, sans-serif; }
  .wrap { max-width: 560px; margin: 40px auto; background: #111; border: 1px solid #1f1f1f; }
  .hdr  { background: #0a0a0a; padding: 32px 36px 24px; border-bottom: 1px solid #1f1f1f; }
  .ttl  { font-size: 11px; letter-spacing: 0.3em; text-transform: uppercase; color: #dc143c; margin-bottom: 6px; }
  .name { font-size: 28px; font-weight: 900; text-transform: uppercase; color: #fff; letter-spacing: 0.05em; }
  .body { padding: 32px 36px; }
  .row  { margin-bottom: 22px; }
  .lbl  { font-size: 10px; letter-spacing: 0.25em; text-transform: uppercase; color: #555; margin-bottom: 4px; }
  .val  { font-size: 14px; color: #ccc; line-height: 1.6; }
  .msg  { background: #0a0a0a; border: 1px solid #1f1f1f; padding: 16px 20px; border-radius: 2px; }
  .p    { font-size: 14px; color: #888; line-height: 1.8; margin-bottom: 16px; }
  .ftr  { padding: 20px 36px; border-top: 1px solid #1f1f1f; }
  .ftr p { font-size: 11px; color: #333; letter-spacing: 0.1em; margin: 0; }
  .accent { color: #c9a84c; }
`;

function artistHtml(d: { name: string; email: string; mobile: string; description: string }) {
  return `<!DOCTYPE html>
<html>
  <head><meta charset="utf-8" /><style>${baseCss}</style></head>
  <body>
    <div class="wrap">
      <div class="hdr">
        <div class="ttl">New Inquiry</div>
        <div class="name">PRABA<span class="accent">.</span></div>
      </div>
      <div class="body">
        <div class="row"><div class="lbl">Full Name</div><div class="val">${escapeHtml(d.name)}</div></div>
        <div class="row"><div class="lbl">Email</div><div class="val"><a href="mailto:${escapeHtml(d.email)}" style="color:#c9a84c;text-decoration:none;">${escapeHtml(d.email)}</a></div></div>
        <div class="row"><div class="lbl">Mobile</div><div class="val">${escapeHtml(d.mobile)}</div></div>
        <div class="row"><div class="lbl">Message</div><div class="val msg">${escapeHtml(d.description).replace(/\n/g, "<br/>")}</div></div>
      </div>
      <div class="ftr">
        <p>Sent via lilromepraba.com contact form &nbsp;·&nbsp; Reply directly to respond to ${escapeHtml(d.name)}</p>
      </div>
    </div>
  </body>
</html>`;
}

function senderHtml(name: string) {
  return `<!DOCTYPE html>
<html>
  <head><meta charset="utf-8" /><style>${baseCss}</style></head>
  <body>
    <div class="wrap">
      <div class="hdr">
        <div class="ttl">Message Received</div>
        <div class="name">PRABA<span class="accent">.</span></div>
      </div>
      <div class="body">
        <p class="p">Hey ${escapeHtml(name)},</p>
        <p class="p">Your message has landed. The team will review your inquiry and get back to you within 24–48 hours.</p>
        <p class="p">Sri Lanka's hardest — every bar a statement.</p>
        <p class="p" style="color:#555;font-size:12px;font-style:italic;">— Lil Rome Praba Team</p>
      </div>
      <div class="ftr"><p>© 2026 LIL ROME PRABA Official. All rights reserved.</p></div>
    </div>
  </body>
</html>`;
}

// ── Handler ───────────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  try {
    // 1. Origin check (blocks other websites / scripts posting to this endpoint from browsers)
    const origin = req.headers.get("origin");
    if (!origin || !ALLOWED_ORIGINS.includes(origin)) {
      return respond({ message: "Forbidden." }, 403);
    }

    // 2. Per-IP rate limit (before any heavier work)
    const ip = getClientIp(req);
    if (!(await ipLimiter(ip))) {
      return respond({ message: "Too many requests. Please try again later." }, 429);
    }

    // 3. Content-type + body size limits
    if (!req.headers.get("content-type")?.includes("application/json")) {
      return respond({ message: "Unsupported content type." }, 415);
    }
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) {
      return respond({ message: "Request too large." }, 413);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return respond({ message: "Invalid request." }, 400);
    }

    // 4. Honeypot: real users never fill this hidden field. Pretend success so bots move on.
    const hp = (parsed as { website?: unknown } | null)?.website;
    if (typeof hp === "string" && hp.trim() !== "") {
      return respond({ message: "Message sent successfully." });
    }

    // 5. Joi validation (types, lengths, formats, strips unknown fields)
    const { error, value } = schema.validate(parsed);
    if (error) {
      const errors = error.details.map((d) => ({
        field: String(d.path[0] ?? "form"),
        message: `Invalid ${String(d.path[0] ?? "input")}.`,
      }));
      return respond({ message: "Please check your details and try again.", errors }, 400);
    }
    const { name, email, mobile, description, captchaToken } = value as ContactData;

    // 6. Bot check (Google reCAPTCHA v3, invisible)
    if (!(await verifyRecaptcha(captchaToken, ip))) {
      return respond({ message: "Verification failed. Please try again." }, 400);
    }

    // 7. Abuse limits: per recipient email + global daily cap
    if (!(await emailLimiter(email))) {
      return respond({ message: "Too many requests. Please try again later." }, 429);
    }
    if (!(await globalLimiter("all"))) {
      return respond({ message: "We're receiving a lot of messages. Please try again later." }, 429);
    }

    // 8. Server config check
    const { GMAIL_USER, GMAIL_APP_PASSWORD, CONTACT_TO } = process.env;
    if (!GMAIL_USER || !GMAIL_APP_PASSWORD || !CONTACT_TO) {
      console.error("[contact] Missing GMAIL_USER / GMAIL_APP_PASSWORD / CONTACT_TO env vars");
      return respond({ message: "Failed to send message. Please try again later." }, 500);
    }

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });

    // 9. Send. The artist's email must succeed; the auto-reply is best-effort.
    const [toArtist, toSender] = await Promise.allSettled([
      transporter.sendMail({
        from: `"Lil Rome Praba Website" <${GMAIL_USER}>`,
        to: CONTACT_TO,
        replyTo: email,
        subject: `[New Inquiry] ${name} — Booking / Press Contact`,
        html: artistHtml({ name, email, mobile, description }),
      }),
      transporter.sendMail({
        from: { name: "Lil Rome Praba", address: CONTACT_TO },
        to: email,
        subject: "We got your message — Lil Rome Praba",
        html: senderHtml(name),
      }),
    ]);

    if (toArtist.status === "rejected") {
      console.error("[contact] Failed to email artist:", toArtist.reason);
      return respond({ message: "Failed to send message. Please try again later." }, 500);
    }
    if (toSender.status === "rejected") {
      console.warn("[contact] Auto-reply failed:", toSender.reason);
    }

    return respond({ message: "Message sent successfully." });
  } catch (err) {
    console.error("[contact] Unexpected error:", err);
    return respond({ message: "Failed to send message. Please try again later." }, 500);
  }
}