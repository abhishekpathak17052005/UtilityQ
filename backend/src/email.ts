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
  securityNote: string
) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #F7F9F8; color: #10201D;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #F7F9F8; padding: 40px 20px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 16px; box-shadow: 0 4px 16px rgba(7, 27, 24, 0.08); overflow: hidden;">
          <tr>
            <td style="background: linear-gradient(135deg, #071B18 0%, #0B2F28 100%); padding: 40px 40px 32px; text-align: center;">
              <h1 style="margin: 0; font-size: 24px; font-weight: 750; color: #FFFFFF; letter-spacing: 0.12em;">UtilityQ</h1>
              <p style="margin: 8px 0 0; font-size: 11px; font-weight: 600; color: #7FD4B5; letter-spacing: 0.08em; text-transform: uppercase;">Operations OS</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 44px 40px;">
              <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #071B18;">${heading}</h2>
              ${bodyHtml}
              <div style="margin-top: 32px; padding: 16px; background-color: #FFF9F5; border-left: 3px solid #F79009; border-radius: 8px; text-align: left;">
                <p style="margin: 0; font-size: 13px; font-weight: 600; color: #7A6651;">Security Notice</p>
                <p style="margin: 8px 0 0; font-size: 13px; line-height: 1.5; color: #7A6651;">${securityNote}</p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding: 24px 40px; background-color: #F8FBF9; border-top: 1px solid #E8F0EB; text-align: center;">
              <p style="margin: 0 0 8px; font-size: 12px; color: #6B9B88; font-weight: 500;">UtilityQ Operations OS</p>
              <p style="margin: 0; font-size: 11px; color: #8FB5A3;">Consulting operations & billing workspace</p>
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
    "Reset Your Password",
    `<p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6; color: #10201D;">We received a request to reset your UtilityQ password. Click the button below to choose a new password:</p>
     <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 32px 0;">
       <tr>
         <td style="border-radius: 10px; background-color: #0FA968;">
           <a href="${resetUrl}" style="display: inline-block; padding: 14px 32px; font-size: 14px; font-weight: 650; color: #FFFFFF; text-decoration: none; border-radius: 10px;">Reset Password</a>
         </td>
       </tr>
     </table>
     <p style="margin: 24px 0 8px; font-size: 13px; line-height: 1.6; color: #6B7C78;">Or copy and paste this link into your browser:</p>
     <p style="margin: 0 0 24px; padding: 12px 16px; background-color: #F8FBF9; border: 1px solid #E0EBE5; border-radius: 8px; font-size: 12px; color: #0FA968; word-break: break-all;">${resetUrl}</p>`,
    "This link expires in 1 hour. If you did not request a password reset, please ignore this email or contact your administrator if you have concerns."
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
    "Runtime Error Incident Detected",
    `<p style="margin: 0 0 18px; font-size: 14px; line-height: 1.6; color: #10201D;">A runtime error was automatically captured in UtilityQ:</p>
     <div style="margin: 0 0 20px; padding: 14px 16px; border-radius: 10px; background: #FEF2F2; border: 1px solid #FECACA; font-size: 13px; color: #7F1D1D;">
       <p style="margin: 0 0 6px;"><strong>Source:</strong> ${escapeHtml(params.source)}</p>
       <p style="margin: 0 0 6px;"><strong>Path:</strong> <code style="font-family: monospace;">${safePath}</code></p>
       ${params.statusCode ? `<p style="margin: 0 0 6px;"><strong>Status:</strong> ${params.statusCode}</p>` : ""}
       <p style="margin: 0 0 6px;"><strong>Time (UTC):</strong> ${safeTime}</p>
       <p style="margin: 8px 0 0;"><strong>Message:</strong><br/>${safeMessage}</p>
     </div>
     <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 24px 0;">
       <tr>
         <td style="border-radius: 10px; background-color: #047857;">
           <a href="${consoleUrl}" style="display: inline-block; padding: 12px 26px; font-size: 14px; font-weight: 650; color: #FFFFFF; text-decoration: none; border-radius: 10px;">Open Superadmin Console</a>
         </td>
       </tr>
     </table>`,
    "Duplicate alerts for the same error signature are throttled for 5 minutes to prevent inbox flooding."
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
    "Password Change Code",
    `<p style="margin: 0 0 32px; font-size: 15px; line-height: 1.6; color: #10201D;">Enter this verification code to complete your password change:</p>
     <div style="margin: 32px 0; padding: 24px; background: linear-gradient(135deg, #E8F7F0 0%, #F0F9F5 100%); border: 2px solid #0FA968; border-radius: 12px; text-align: center;">
       <p style="margin: 0; font-size: 38px; font-weight: 800; color: #0FA968; letter-spacing: 12px; font-variant-numeric: tabular-nums;">${params.code}</p>
     </div>
     <p style="margin: 24px 0 0; font-size: 13px; line-height: 1.6; color: #6B7C78;">This code is valid for <strong style="color: #071B18;">10 minutes</strong>.</p>`,
    "If you did not request this code, please ignore this email or contact your administrator immediately if you have concerns about your account security."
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
