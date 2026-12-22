import { TRPCError } from "@trpc/server";
import nodemailer from "nodemailer";

function authEmailSender() {
  return (
    process.env.AUTH_EMAIL_FROM ||
    process.env.RESEND_FROM_EMAIL ||
    "UtilityQ <onboarding@resend.dev>"
  )
    .trim()
    .replace(/^"?nexcore"?\s*(?=<)/i, "UtilityQ ");
}

function renderAuthEmailLayout(
  title: string,
  heading: string,
  bodyHtml: string,
  securityNote: string,
  badge?: { label: string; bg: string; color: string; border: string }
) {
  const pill = badge ?? {
    label: "Security",
    bg: "rgba(16, 185, 129, 0.18)",
    color: "#A7F3D0",
    border: "rgba(167, 243, 208, 0.35)",
  };
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #F1F5F9; color: #0F172A; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #F1F5F9; padding: 40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width: 100%; max-width: 600px; background-color: #FFFFFF; border-radius: 18px; border: 1px solid #E2E8F0; box-shadow: 0 12px 32px -12px rgba(15, 23, 42, 0.12); overflow: hidden;">
          <tr>
            <td style="height: 4px; background: linear-gradient(90deg, #10B981 0%, #047857 55%, #0D9488 100%); font-size: 0; line-height: 0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="background: linear-gradient(135deg, #042F2E 0%, #064E3B 65%, #047857 100%); padding: 26px 36px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="left" valign="middle">
                    <table role="presentation" cellpadding="0" cellspacing="0">
                      <tr>
                        <td valign="middle" style="padding-right: 12px;">
                          <div style="width: 34px; height: 34px; border-radius: 9px; background: linear-gradient(135deg, #34D399 0%, #059669 100%); color: #042F2E; font-size: 16px; font-weight: 900; line-height: 34px; text-align: center;">U</div>
                        </td>
                        <td valign="middle">
                          <div style="font-size: 19px; font-weight: 800; color: #FFFFFF; letter-spacing: 0.02em; line-height: 1.15;">UtilityQ</div>
                          <div style="font-size: 10px; font-weight: 700; color: #A7F3D0; letter-spacing: 0.14em; text-transform: uppercase; margin-top: 2px;">Operations OS</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display: inline-block; padding: 5px 11px; border-radius: 999px; background-color: ${pill.bg}; border: 1px solid ${pill.border}; color: ${pill.color}; font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; white-space: nowrap;">${pill.label}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 36px 32px;">
              <h2 style="margin: 0 0 12px; font-size: 22px; font-weight: 800; color: #0F172A; letter-spacing: -0.02em; line-height: 1.3;">${heading}</h2>
              ${bodyHtml}
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top: 28px; background-color: #F8FAFC; border: 1px solid #E2E8F0; border-left: 3px solid #059669; border-radius: 10px;">
                <tr>
                  <td style="padding: 14px 16px;">
                    <p style="margin: 0; font-size: 11px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: #065F46;">Security Notice</p>
                    <p style="margin: 6px 0 0; font-size: 12.5px; line-height: 1.55; color: #475569;">${securityNote}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 36px; background-color: #F8FAFC; border-top: 1px solid #E2E8F0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="left" style="font-size: 11.5px; color: #64748B;">
                    <strong style="color: #334155;">UtilityQ Operations OS</strong> &middot; Consulting &amp; Billing Platform
                  </td>
                  <td align="right" style="font-size: 11.5px;">
                    <a href="https://utilityq.cv" style="color: #047857; font-weight: 700; text-decoration: none;">utilityq.cv</a>
                  </td>
                </tr>
                <tr>
                  <td colspan="2" style="padding-top: 6px; font-size: 11px; color: #94A3B8;">
                    Automated system notification &middot; Please do not reply directly to this email.
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendPasswordResetEmail(params: {
  to: string;
  appUrl: string;
  token: string;
}) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = authEmailSender();
  const hasCustomSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  const rawBaseUrl = (params.appUrl || "").trim().replace(/\/+$/, "");
  const isLocalBase = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(
    rawBaseUrl
  );
  const baseUrl =
    process.env.NODE_ENV === "production" && (!rawBaseUrl || isLocalBase)
      ? "https://utilityq.cv"
      : rawBaseUrl || "https://utilityq.cv";

  if ((!apiKey && !hasCustomSmtp) || !from || !baseUrl) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Password reset email is not configured.",
    });
  }

  const resetUrl = `${baseUrl}/?resetToken=${encodeURIComponent(params.token)}`;
  const html = renderAuthEmailLayout(
    "Reset your UtilityQ password",
    "Reset your password",
    `<p style="margin: 0 0 22px; font-size: 14.5px; line-height: 1.65; color: #334155;">We received a request to reset the password for your UtilityQ account. Click the button below to choose a new password.</p>
     <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 26px 0;">
       <tr>
         <td style="border-radius: 10px; background: linear-gradient(135deg, #059669 0%, #047857 100%); box-shadow: 0 6px 16px -6px rgba(4, 120, 87, 0.45);">
           <a href="${resetUrl}" style="display: inline-block; padding: 13px 28px; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 10px;">Reset Password &rarr;</a>
         </td>
       </tr>
     </table>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 20px 0 0; background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px;">
       <tr>
         <td style="padding: 12px 14px;">
           <div style="font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #64748B; margin-bottom: 5px;">Direct link</div>
           <a href="${resetUrl}" style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #047857; word-break: break-all; text-decoration: none;">${resetUrl}</a>
         </td>
       </tr>
     </table>`,
    "This link is single-use and expires in 1 hour. If you did not request a password reset, you can safely ignore this email.",
    {
      label: "Password Reset",
      bg: "rgba(52, 211, 153, 0.2)",
      color: "#D1FAE5",
      border: "rgba(167, 243, 208, 0.4)",
    }
  );

  let sent = false;
  let resendStatus: number | null = null;

  if (apiKey) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: "Reset your UtilityQ password",
        html,
      }),
    });

    if (response.ok) {
      sent = true;
    } else {
      resendStatus = response.status;
      const providerError = (await response.json().catch(() => null)) as {
        name?: string;
        message?: string;
      } | null;
      const detail = providerError?.message
        ?.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
        .slice(0, 300);
      console.error("Password reset email delivery via Resend failed", {
        status: response.status,
        code: providerError?.name ?? "unknown",
        detail,
      });
    }
  }

  if (!sent && hasCustomSmtp) {
    try {
      const smtpHost = process.env.SMTP_HOST!.trim();
      const smtpPort = Number(process.env.SMTP_PORT || 465);
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: process.env.SMTP_SECURE
          ? process.env.SMTP_SECURE === "true"
          : smtpPort === 465,
        auth: {
          user: process.env.SMTP_USER!.trim(),
          pass: process.env.SMTP_PASS!.trim(),
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
      const smtpUser = process.env.SMTP_USER!.trim();
      const smtpFrom =
        from && !/onboarding@resend\.dev/i.test(from)
          ? from
          : `UtilityQ <${smtpUser}>`;
      await transporter.sendMail({
        from: smtpFrom,
        to: params.to,
        subject: "Reset your UtilityQ password",
        html,
      });
      transporter.close();
      sent = true;
    } catch (smtpError) {
      console.error(
        "Password reset SMTP delivery failed",
        smtpError instanceof Error
          ? smtpError.message.slice(0, 200)
          : "unknown error"
      );
    }
  }

  if (!sent) {
    if (resendStatus === 403) {
      console.error(
        "[Email Config] Resend returned 403. Verify your sender domain (e.g. utilityq.cv) and set AUTH_EMAIL_FROM=UtilityQ <no-reply@utilityq.cv> or configure SMTP_HOST/SMTP_USER/SMTP_PASS."
      );
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message:
          "Password reset emails are temporarily unavailable while sender verification is being completed. Please contact your administrator or try again shortly.",
      });
    }
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message:
        "Could not send the password reset email. Please try again later.",
    });
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Sends a runtime error incident alert email to the platform admin/superadmin.
 * Uses Resend (or custom SMTP fallback). Never throws so request handling is unaffected.
 */
export async function sendErrorIncidentEmail(params: {
  to: string;
  source: "backend" | "frontend";
  message: string;
  path?: string | null;
  statusCode?: number | null;
  occurredAt: Date;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = authEmailSender();
  const hasCustomSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  if ((!apiKey && !hasCustomSmtp) || !from || !params.to) {
    return false;
  }

  const safePath = escapeHtml(params.path || "unknown");
  const safeMessage = escapeHtml(params.message.slice(0, 600));
  const safeTime = escapeHtml(params.occurredAt.toISOString());
  const subject = `[UtilityQ Alert] ${params.source.toUpperCase()} error on ${params.path || "app"}`;
  const consoleUrl = "https://utilityq.cv/superadmin";

  const html = renderAuthEmailLayout(
    subject,
    "Runtime error incident detected",
    `<p style="margin: 0 0 20px; font-size: 14.5px; line-height: 1.6; color: #334155;">UtilityQ automatically captured a runtime error requiring platform administrator attention.</p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; margin-bottom: 16px;">
       <tr>
         <td style="padding: 11px 14px; background-color: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 11.5px; font-weight: 700; color: #64748B; width: 34%;">Source</td>
         <td style="padding: 11px 14px; background-color: #FFFFFF; border-bottom: 1px solid #E2E8F0; font-size: 12.5px; font-weight: 700; color: #0F172A; text-transform: uppercase;">
           <span style="display: inline-block; padding: 2px 9px; border-radius: 999px; background-color: #FFF1F2; color: #BE123C; border: 1px solid #FECDD3; font-size: 11px;">${escapeHtml(params.source)}</span>
         </td>
       </tr>
       ${
         params.statusCode
           ? `<tr>
         <td style="padding: 11px 14px; background-color: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 11.5px; font-weight: 700; color: #64748B;">HTTP Status</td>
         <td style="padding: 11px 14px; background-color: #FFFFFF; border-bottom: 1px solid #E2E8F0; font-size: 12.5px; font-weight: 800; color: #BE123C;">${params.statusCode}</td>
       </tr>`
           : ""
       }
       <tr>
         <td style="padding: 11px 14px; background-color: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 11.5px; font-weight: 700; color: #64748B;">Endpoint Path</td>
         <td style="padding: 11px 14px; background-color: #FFFFFF; border-bottom: 1px solid #E2E8F0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #0F172A; word-break: break-all;">${safePath}</td>
       </tr>
       <tr>
         <td style="padding: 11px 14px; background-color: #F8FAFC; font-size: 11.5px; font-weight: 700; color: #64748B;">Occurred (UTC)</td>
         <td style="padding: 11px 14px; background-color: #FFFFFF; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #475569;">${safeTime}</td>
       </tr>
     </table>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #FFF1F2; border: 1px solid #FECDD3; border-left: 4px solid #E11D48; border-radius: 10px;">
       <tr>
         <td style="padding: 14px 16px;">
           <div style="font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #9F1239; margin-bottom: 6px;">Error Message</div>
           <div style="font-size: 13px; line-height: 1.55; color: #4C0519; word-break: break-word;">${safeMessage}</div>
         </td>
       </tr>
     </table>
     <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 26px 0 0;">
       <tr>
         <td style="border-radius: 10px; background: linear-gradient(135deg, #059669 0%, #047857 100%); box-shadow: 0 6px 16px -6px rgba(4, 120, 87, 0.45);">
           <a href="${consoleUrl}" style="display: inline-block; padding: 12px 26px; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 10px;">Open Superadmin Console &rarr;</a>
         </td>
       </tr>
     </table>`,
    "Duplicate alerts for the same error signature are throttled for 5 minutes to prevent inbox flooding. This alert is sent exclusively to the platform administrator.",
    {
      label: "Incident Alert",
      bg: "rgba(251, 113, 133, 0.22)",
      color: "#FFE4E6",
      border: "rgba(253, 164, 175, 0.45)",
    }
  );

  if (apiKey) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          from,
          to: [params.to],
          subject,
          html,
        }),
      });
      if (response.ok) return true;
    } catch {
      // Fall through to custom SMTP if configured
    }
  }

  if (hasCustomSmtp) {
    try {
      const smtpHost = process.env.SMTP_HOST!.trim();
      const smtpPort = Number(process.env.SMTP_PORT || 465);
      const smtpUser = process.env.SMTP_USER!.trim();
      const smtpFrom =
        from && !/onboarding@resend\.dev/i.test(from)
          ? from
          : `UtilityQ <${smtpUser}>`;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: process.env.SMTP_SECURE
          ? process.env.SMTP_SECURE === "true"
          : smtpPort === 465,
        auth: { user: smtpUser, pass: process.env.SMTP_PASS!.trim() },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 12000,
      });
      await transporter.sendMail({
        from: smtpFrom,
        to: params.to,
        subject,
        html,
      });
      transporter.close();
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

async function deliverEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = authEmailSender();
  const hasCustomSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  if ((!apiKey && !hasCustomSmtp) || !from || !params.to) {
    return false;
  }

  if (apiKey) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          from,
          to: [params.to],
          subject: params.subject,
          html: params.html,
        }),
      });
      if (response.ok) return true;
    } catch {
      // Fall through to custom SMTP if configured
    }
  }

  if (hasCustomSmtp) {
    try {
      const smtpHost = process.env.SMTP_HOST!.trim();
      const smtpPort = Number(process.env.SMTP_PORT || 465);
      const smtpUser = process.env.SMTP_USER!.trim();
      const smtpFrom =
        from && !/onboarding@resend\.dev/i.test(from)
          ? from
          : `UtilityQ <${smtpUser}>`;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: process.env.SMTP_SECURE
          ? process.env.SMTP_SECURE === "true"
          : smtpPort === 465,
        auth: { user: smtpUser, pass: process.env.SMTP_PASS!.trim() },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 12000,
      });
      await transporter.sendMail({
        from: smtpFrom,
        to: params.to,
        subject: params.subject,
        html: params.html,
      });
      transporter.close();
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Sends a 6-digit email verification code (2-step verification) when a new user signs up.
 */
export async function sendEmailVerificationCodeEmail(params: {
  to: string;
  name?: string | null;
  code: string;
}): Promise<boolean> {
  if (
    process.env.NODE_ENV === "test" ||
    /\.(example|test)$/i.test(params.to.trim())
  ) {
    return true;
  }

  const greeting = params.name?.trim()
    ? `Hi ${escapeHtml(params.name.trim())}, welcome to UtilityQ.`
    : "Welcome to UtilityQ.";
  const html = renderAuthEmailLayout(
    "Verify your UtilityQ email",
    "Complete your 2-step email verification",
    `<p style="margin: 0 0 18px; font-size: 14.5px; line-height: 1.65; color: #334155;">${greeting} Enter the 6-digit verification code below to confirm your email address and activate your workspace account.</p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 22px 0; background: linear-gradient(135deg, #ECFDF5 0%, #F0FDFA 100%); border: 1.5px solid #6EE7B7; border-radius: 14px;">
       <tr>
         <td align="center" style="padding: 24px 16px;">
           <div style="font-size: 10.5px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #047857; margin-bottom: 8px;">Verification Code</div>
           <div style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 36px; font-weight: 800; color: #064E3B; letter-spacing: 10px; font-variant-numeric: tabular-nums;">${escapeHtml(params.code)}</div>
           <div style="font-size: 12px; color: #065F46; margin-top: 10px; font-weight: 600;">Valid for 10 minutes &middot; Single use</div>
         </td>
       </tr>
     </table>
     <p style="margin: 0; font-size: 13px; line-height: 1.55; color: #64748B;">Once verified, you'll be signed in automatically and can request access to your organization or complete your workspace setup.</p>`,
    "Never share this code with anyone. UtilityQ staff will never ask you for your verification code. If you did not create an account, you can safely ignore this email.",
    {
      label: "2-Step Verify",
      bg: "rgba(52, 211, 153, 0.22)",
      color: "#D1FAE5",
      border: "rgba(167, 243, 208, 0.45)",
    }
  );

  return deliverEmail({
    to: params.to,
    subject: `${params.code} is your UtilityQ verification code`,
    html,
  });
}

/**
 * Sends a confirmation email to the visitor who submitted a Custom Enterprise sales inquiry.
 */
export async function sendSalesInquiryConfirmationEmail(params: {
  to: string;
  contactName: string;
  companyName: string;
  expectedSeats: number;
}): Promise<boolean> {
  if (
    process.env.NODE_ENV === "test" ||
    /\.(example|test)$/i.test(params.to.trim())
  ) {
    return true;
  }

  const safeName = escapeHtml(params.contactName.trim());
  const safeCompany = escapeHtml(params.companyName.trim());
  const html = renderAuthEmailLayout(
    "We received your UtilityQ Enterprise inquiry",
    "Enterprise inquiry received",
    `<p style="margin: 0 0 18px; font-size: 14.5px; line-height: 1.65; color: #334155;">Hi ${safeName}, thank you for reaching out to UtilityQ Enterprise Licensing.</p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; margin-bottom: 18px;">
       <tr>
         <td style="padding: 11px 14px; background-color: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 11.5px; font-weight: 700; color: #64748B; width: 38%;">Organization</td>
         <td style="padding: 11px 14px; background-color: #FFFFFF; border-bottom: 1px solid #E2E8F0; font-size: 13px; font-weight: 700; color: #0F172A;">${safeCompany}</td>
       </tr>
       <tr>
         <td style="padding: 11px 14px; background-color: #F8FAFC; font-size: 11.5px; font-weight: 700; color: #64748B;">Estimated Seats</td>
         <td style="padding: 11px 14px; background-color: #FFFFFF; font-size: 13px; font-weight: 700; color: #047857;">${params.expectedSeats}+ active users</td>
       </tr>
     </table>
     <p style="margin: 0 0 22px; font-size: 14px; line-height: 1.6; color: #475569;">Our licensing desk is reviewing your requirements and will follow up shortly with custom volume pricing, billing terms, and onboarding options.</p>
     <table role="presentation" cellpadding="0" cellspacing="0">
       <tr>
         <td style="border-radius: 10px; background: linear-gradient(135deg, #059669 0%, #047857 100%);">
           <a href="https://utilityq.cv/pricing" style="display: inline-block; padding: 12px 24px; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 10px;">View Plans &amp; Features &rarr;</a>
         </td>
       </tr>
     </table>`,
    "This is an automated confirmation of your enterprise licensing request submitted on utilityq.cv.",
    {
      label: "Enterprise",
      bg: "rgba(52, 211, 153, 0.22)",
      color: "#D1FAE5",
      border: "rgba(167, 243, 208, 0.45)",
    }
  );

  return deliverEmail({
    to: params.to,
    subject: `UtilityQ Enterprise inquiry received (${params.expectedSeats}+ seats)`,
    html,
  });
}

/**
 * Notifies the platform admin/sales desk when a Custom Enterprise inquiry is submitted.
 */
export async function sendSalesInquiryAdminEmail(params: {
  to: string;
  contactName: string;
  workEmail: string;
  companyName: string;
  phone?: string | null;
  expectedSeats: number;
  notes?: string | null;
}): Promise<boolean> {
  if (
    process.env.NODE_ENV === "test" ||
    /\.(example|test)$/i.test(params.to.trim())
  ) {
    return true;
  }

  const safeName = escapeHtml(params.contactName.trim());
  const safeWorkEmail = escapeHtml(params.workEmail.trim());
  const safeCompany = escapeHtml(params.companyName.trim());
  const safePhone = params.phone?.trim()
    ? escapeHtml(params.phone.trim())
    : "Not provided";
  const safeNotes = params.notes?.trim()
    ? escapeHtml(params.notes.trim())
    : "No additional notes";

  const html = renderAuthEmailLayout(
    `New Enterprise Inquiry: ${safeCompany}`,
    "New Custom Enterprise inquiry",
    `<p style="margin: 0 0 18px; font-size: 14.5px; line-height: 1.6; color: #334155;">A prospective customer submitted a Custom Enterprise licensing request from the pricing page.</p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border: 1px solid #E2E8F0; border-radius: 12px; overflow: hidden; margin-bottom: 16px;">
       <tr>
         <td style="padding: 10px 14px; background-color: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 11.5px; font-weight: 700; color: #64748B; width: 34%;">Organization</td>
         <td style="padding: 10px 14px; background-color: #FFFFFF; border-bottom: 1px solid #E2E8F0; font-size: 13px; font-weight: 700; color: #0F172A;">${safeCompany}</td>
       </tr>
       <tr>
         <td style="padding: 10px 14px; background-color: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 11.5px; font-weight: 700; color: #64748B;">Contact Name</td>
         <td style="padding: 10px 14px; background-color: #FFFFFF; border-bottom: 1px solid #E2E8F0; font-size: 13px; color: #0F172A;">${safeName}</td>
       </tr>
       <tr>
         <td style="padding: 10px 14px; background-color: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 11.5px; font-weight: 700; color: #64748B;">Work Email</td>
         <td style="padding: 10px 14px; background-color: #FFFFFF; border-bottom: 1px solid #E2E8F0; font-size: 13px; color: #047857;">${safeWorkEmail}</td>
       </tr>
       <tr>
         <td style="padding: 10px 14px; background-color: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 11.5px; font-weight: 700; color: #64748B;">Phone</td>
         <td style="padding: 10px 14px; background-color: #FFFFFF; border-bottom: 1px solid #E2E8F0; font-size: 13px; color: #334155;">${safePhone}</td>
       </tr>
       <tr>
         <td style="padding: 10px 14px; background-color: #F8FAFC; border-bottom: 1px solid #E2E8F0; font-size: 11.5px; font-weight: 700; color: #64748B;">Expected Seats</td>
         <td style="padding: 10px 14px; background-color: #FFFFFF; border-bottom: 1px solid #E2E8F0; font-size: 13px; font-weight: 800; color: #047857;">${params.expectedSeats}+ active users</td>
       </tr>
       <tr>
         <td style="padding: 10px 14px; background-color: #F8FAFC; font-size: 11.5px; font-weight: 700; color: #64748B;">Notes</td>
         <td style="padding: 10px 14px; background-color: #FFFFFF; font-size: 12.5px; color: #334155; line-height: 1.55;">${safeNotes}</td>
       </tr>
     </table>`,
    "Sent exclusively to the UtilityQ platform administrator/sales desk.",
    {
      label: "New Lead",
      bg: "rgba(56, 189, 248, 0.22)",
      color: "#E0F2FE",
      border: "rgba(125, 211, 252, 0.45)",
    }
  );

  return deliverEmail({
    to: params.to,
    subject: `[UtilityQ Sales] ${params.companyName.trim()} (${params.expectedSeats}+ seats)`,
    html,
  });
}

/**
 * Sends a welcome email when a visitor subscribes for product updates.
 */
export async function sendNewsletterWelcomeEmail(params: {
  to: string;
}): Promise<boolean> {
  const html = renderAuthEmailLayout(
    "Welcome to UtilityQ Updates",
    "You're subscribed to UtilityQ updates",
    `<p style="margin: 0 0 18px; font-size: 14.5px; line-height: 1.65; color: #334155;">Thanks for joining! We'll send you concise updates whenever we ship new features, improvements, and platform milestones.</p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 18px 0; background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px;">
       <tr>
         <td style="padding: 14px 16px; font-size: 13px; line-height: 1.6; color: #334155;">
           <strong style="color: #0F172A;">What you'll receive:</strong>
           <ul style="margin: 8px 0 0; padding-left: 18px; color: #475569;">
             <li>Major product &amp; feature release notes</li>
             <li>Security and billing workflow enhancements</li>
             <li>Practical tips for consulting operations</li>
           </ul>
         </td>
       </tr>
     </table>
     <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 24px 0 0;">
       <tr>
         <td style="border-radius: 10px; background: linear-gradient(135deg, #059669 0%, #047857 100%); box-shadow: 0 6px 16px -6px rgba(4, 120, 87, 0.45);">
           <a href="https://utilityq.cv" style="display: inline-block; padding: 12px 26px; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 10px;">Explore UtilityQ &rarr;</a>
         </td>
       </tr>
     </table>`,
    "We respect your inbox and only send occasional product release announcements. If you didn't subscribe, you can ignore this email.",
    {
      label: "Updates",
      bg: "rgba(52, 211, 153, 0.2)",
      color: "#D1FAE5",
      border: "rgba(167, 243, 208, 0.4)",
    }
  );
  return deliverEmail({
    to: params.to,
    subject: "Welcome to UtilityQ product updates",
    html,
  });
}

/**
 * Sends a feature announcement email to a registered user or subscriber.
 */
export async function sendFeatureAnnouncementEmail(params: {
  to: string;
  title: string;
  summary: string;
  highlights?: string[];
  ctaUrl?: string;
}): Promise<boolean> {
  const safeTitle = escapeHtml(params.title.trim());
  const safeSummary = escapeHtml(params.summary.trim());
  const ctaUrl =
    params.ctaUrl && /^https:\/\/utilityq\.cv/i.test(params.ctaUrl.trim())
      ? params.ctaUrl.trim()
      : "https://utilityq.cv";
  const highlightsHtml =
    params.highlights && params.highlights.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 18px 0; background-color: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 12px;">
           <tr>
             <td style="padding: 14px 16px; font-size: 13px; line-height: 1.6; color: #064E3B;">
               <div style="font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #047857; margin-bottom: 6px;">Highlights</div>
               <ul style="margin: 0; padding-left: 18px;">
                 ${params.highlights
                   .slice(0, 8)
                   .map(item => `<li style="margin-bottom: 4px;">${escapeHtml(item.trim())}</li>`)
                   .join("")}
               </ul>
             </td>
           </tr>
         </table>`
      : "";

  const html = renderAuthEmailLayout(
    `New in UtilityQ: ${safeTitle}`,
    safeTitle,
    `<p style="margin: 0 0 18px; font-size: 14.5px; line-height: 1.65; color: #334155;">${safeSummary}</p>
     ${highlightsHtml}
     <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 24px 0 0;">
       <tr>
         <td style="border-radius: 10px; background: linear-gradient(135deg, #059669 0%, #047857 100%); box-shadow: 0 6px 16px -6px rgba(4, 120, 87, 0.45);">
           <a href="${ctaUrl}" style="display: inline-block; padding: 12px 26px; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 10px;">See What's New &rarr;</a>
         </td>
       </tr>
     </table>`,
    "You're receiving this announcement because you are a registered UtilityQ user or subscribed to product updates.",
    {
      label: "New Feature",
      bg: "rgba(56, 189, 248, 0.2)",
      color: "#E0F2FE",
      border: "rgba(125, 211, 252, 0.4)",
    }
  );
  return deliverEmail({
    to: params.to,
    subject: `New in UtilityQ: ${params.title.trim().slice(0, 80)}`,
    html,
  });
}

export async function sendPasswordChangeCodeEmail(params: {
  to: string;
  code: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = authEmailSender();
  const host = process.env.SMTP_HOST || "smtp.resend.com";
  const port = Number(process.env.SMTP_PORT || 465);
  const smtpUser = process.env.SMTP_USER || "resend";
  const smtpPassword = process.env.SMTP_PASS || apiKey;

  if (
    !smtpPassword ||
    !from ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Password email delivery is not configured.",
    });
  }

  const html = renderAuthEmailLayout(
    "Your UtilityQ verification code",
    "Verification code",
    `<p style="margin: 0 0 22px; font-size: 14.5px; line-height: 1.6; color: #334155;">Enter the six-digit verification code below to confirm your password change:</p>
     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 22px 0; background: linear-gradient(135deg, #ECFDF5 0%, #F0FDFA 100%); border: 1.5px solid #6EE7B7; border-radius: 14px;">
       <tr>
         <td align="center" style="padding: 24px 16px;">
           <div style="font-size: 10.5px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #047857; margin-bottom: 8px;">One-Time Code</div>
           <div style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 36px; font-weight: 800; color: #064E3B; letter-spacing: 10px; font-variant-numeric: tabular-nums;">${escapeHtml(params.code)}</div>
           <div style="font-size: 12px; color: #065F46; margin-top: 10px; font-weight: 600;">Expires in 10 minutes</div>
         </td>
       </tr>
     </table>`,
    "Never share this code with anyone. If you did not request a password change, ignore this email and review your account security.",
    {
      label: "Verification",
      bg: "rgba(56, 189, 248, 0.2)",
      color: "#E0F2FE",
      border: "rgba(125, 211, 252, 0.4)",
    }
  );

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: process.env.SMTP_SECURE
        ? process.env.SMTP_SECURE === "true"
        : port === 465,
      auth: { user: smtpUser, pass: smtpPassword },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
    await transporter.sendMail({
      from,
      to: params.to,
      subject: "Your UtilityQ password change code",
      text: `Your password change code is ${params.code}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`,
      html,
    });
    transporter.close();
  } catch (error) {
    console.error(
      "Password change SMTP delivery failed",
      error instanceof Error ? error.message.slice(0, 200) : "unknown error"
    );
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message:
        "Could not send the verification code. Check your SMTP settings and try again.",
    });
  }
}
