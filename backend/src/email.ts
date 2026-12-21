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
