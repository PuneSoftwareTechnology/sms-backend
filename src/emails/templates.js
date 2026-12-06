const INSTITUTE_BRANDING = {
  TCH: {
    headerName: 'Tech Concept Hub',
    footerName: 'Tech Concept Hub',
    contact: '7262000918',
    headerColor: '#4a1a8a',
  },
  TECHVAA: {
    headerName: 'Techvaa',
    footerName: 'Techvaa',
    contact: '+91 91755 99880',
    email: 'techvaa24@gmail.com',
    website: 'https://www.techvaa.com',
    headerColor: '#153767',
  },
};

const DEFAULT_BRANDING = {
  headerName: 'Training2Expert Management System',
  footerName: 'Training2Expert Management System',
  contact: '',
  headerColor: '#1a56db',
};

// PST was renamed to TECHVAA. Rows written before the rename migration ran
// still carry the old code, so map it forward rather than falling back to the
// generic system branding.
const LEGACY_INSTITUTES = { PST: 'TECHVAA' };

function getBranding(institute) {
  const code = LEGACY_INSTITUTES[institute] || institute;
  return INSTITUTE_BRANDING[code] || DEFAULT_BRANDING;
}

function baseLayout(content, institute) {
  const brand = getBranding(institute);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { margin: 0; padding: 0; background-color: #f4f4f7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
    .container { max-width: 600px; margin: 0 auto; background-color: #ffffff; }
    .header { background-color: ${brand.headerColor}; padding: 24px 32px; text-align: center; }
    .header h1 { color: #ffffff; margin: 0; font-size: 22px; font-weight: 600; }
    .body { padding: 32px; color: #333333; line-height: 1.6; }
    .body h2 { color: ${brand.headerColor}; margin-top: 0; font-size: 20px; }
    .body p { margin: 0 0 16px; font-size: 15px; }
    .btn { display: inline-block; padding: 12px 28px; background-color: ${brand.headerColor}; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 15px; }
    .info-box { background-color: #f0f4ff; border-left: 4px solid ${brand.headerColor}; padding: 16px; margin: 16px 0; border-radius: 0 6px 6px 0; }
    .info-box p { margin: 0; }
    .footer { padding: 24px 32px; text-align: center; color: #9ca3af; font-size: 13px; border-top: 1px solid #e5e7eb; }
    .footer p { margin: 4px 0; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>${brand.headerName}</h1>
    </div>
    <div class="body">
      ${content}
    </div>
    <div class="footer">
      <p>This is an automated message from ${brand.footerName}.</p>
      ${brand.email ? `<p>Questions? Write to <a href="mailto:${brand.email}" style="color: ${brand.headerColor};">${brand.email}</a>${brand.website ? ` &middot; <a href="${brand.website}" style="color: ${brand.headerColor};">${brand.website.replace(/^https?:\/\//, '')}</a>` : ''}</p>` : ''}
      <p>Please do not reply to this email.</p>
    </div>
  </div>
</body>
</html>`;
}

// Email clients (Gmail app, Outlook) strip or partially apply <head> styles,
// which left the old `.btn` link as a coloured box with no visible label.
// Inline styles on a table cell + the link render reliably everywhere.
function buttonHtml(href, label, institute) {
  const color = getBranding(institute).headerColor;
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" align="center" style="margin: 24px auto;">
  <tr>
    <td align="center" bgcolor="${color}" style="background-color: ${color}; border-radius: 6px;">
      <a href="${href}" target="_blank" style="display: inline-block; padding: 12px 28px; font-family: Arial, Helvetica, sans-serif; font-size: 15px; font-weight: 600; line-height: 20px; color: #ffffff !important; text-decoration: none; border-radius: 6px;"><span style="color: #ffffff;">${label}</span></a>
    </td>
  </tr>
</table>`;
}

function passwordResetTemplate({ name, resetLink }) {
  return {
    subject: 'Reset Your Password',
    html: baseLayout(`
      <h2>Password Reset Request</h2>
      <p>Hi ${name || 'there'},</p>
      <p>We received a request to reset your password. Click the button below to set a new password.</p>
      ${buttonHtml(resetLink, "Reset Password")}
      <p>If the button doesn't work, copy and paste this link into your browser:</p>
      <p style="word-break: break-all; color: #6b7280; font-size: 13px;">${resetLink}</p>
      <p>This link expires in 30 minutes. If you did not request a password reset, please ignore this email.</p>
    `),
  };
}

function paymentReceiptTemplate({ name, amount, receiptUrl }) {
  return {
    subject: 'Payment Confirmation',
    html: baseLayout(`
      <h2>Payment Received</h2>
      <p>Hi ${name || 'there'},</p>
      <p>We have successfully received your payment.</p>
      <div class="info-box">
        <p><strong>Amount Paid:</strong> &#8377;${Number(amount).toLocaleString('en-IN')}</p>
      </div>
      ${receiptUrl ? buttonHtml(receiptUrl, "View Receipt") : ''}
      <p>If you have any questions about this payment, please contact the administration.</p>
    `),
  };
}

function cvDownloadNotificationTemplate({ recruiterName, studentName }) {
  return {
    subject: 'Your CV Was Downloaded by a Recruiter',
    html: baseLayout(`
      <h2>Great News!</h2>
      <p>Hi ${studentName},</p>
      <p>A recruiter has downloaded your CV. This means your profile is getting noticed!</p>
      <div class="info-box">
        <p><strong>Downloaded by:</strong> ${recruiterName}</p>
      </div>
      <p>Make sure your profile is up to date to maximize your chances.</p>
    `),
  };
}

function shortlistNotificationTemplate({ recruiterCompany, studentName, course }) {
  return {
    subject: 'You Have Been Shortlisted!',
    html: baseLayout(`
      <h2>Congratulations, ${studentName}!</h2>
      <p>You have been shortlisted by a recruiter. Keep up the great work!</p>
      <div class="info-box">
        <p><strong>Company:</strong> ${recruiterCompany}</p>
        <p><strong>Skill:</strong> ${course}</p>
      </div>
      <p>The recruiter may reach out to you soon. Make sure your contact details are current.</p>
      <p>Thank you!</p>
    `),
  };
}

function certificateTemplate({ name, certificateUrl }) {
  return {
    subject: 'Your Certificate is Ready',
    html: baseLayout(`
      <h2>Certificate Ready</h2>
      <p>Hi ${name || 'there'},</p>
      <p>Your course certificate is now available for download.</p>
      ${certificateUrl ? buttonHtml(certificateUrl, "Download Certificate") : ''}
      <p>Congratulations on completing your course!</p>
    `),
  };
}

function bulkEmailTemplate({ subject, body, recipientName, institute }) {
  const isHtml = /<\/?[a-z][\s\S]*>/i.test(body);
  const content = isHtml
    ? body
    : `<div style="white-space: pre-wrap;">${body}</div>`;
  const greeting = recipientName
    ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#333;">Hi ${recipientName},</p>`
    : '';
  return {
    subject,
    html: baseLayout(`${greeting}${content}`, institute),
  };
}

function demoDoneTemplate({ institute }) {
  const brand = getBranding(institute);
  return {
    subject: 'Thank You for Attending the Demo Session – Take the Next Step in Your Career',
    html: baseLayout(`
      <p>Dear Candidate,</p>
      <p>Thank you for attending our demo session. We hope you found the session informative &amp; practical.</p>
      <p>At ${brand.headerName}, our focus is not only on teaching concepts but also on helping students gain real industry-oriented practical knowledge, confidence, and job-ready skills.</p>
      <p><strong>&#9989; What you will get in the complete course:</strong></p>
      <ul style="padding-left: 20px; margin: 0 0 16px;">
        <li>Practical hands-on training</li>
        <li>Real-time business scenario explanation</li>
        <li>Guidance from experienced industry trainers</li>
        <li>Interview preparation support</li>
        <li>Resume/CV building assistance</li>
        <li>Recorded sessions &amp; practice materials</li>
        <li>Support for projects and assignments</li>
        <li>Certification guidance</li>
        <li>Placement Assistance</li>
      </ul>
      <p>If you would like to enroll or need complete course details such as syllabus, fees, batch timings, or career guidance, simply contact us.</p>
      <p style="margin-top: 24px;">Best Regards,<br>${brand.footerName}${brand.contact ? `<br>&#128222; Contact: ${brand.contact}` : ''}</p>
    `, institute),
  };
}

export {
  passwordResetTemplate,
  paymentReceiptTemplate,
  cvDownloadNotificationTemplate,
  shortlistNotificationTemplate,
  certificateTemplate,
  bulkEmailTemplate,
  demoDoneTemplate,
};

export default {
  passwordResetTemplate,
  paymentReceiptTemplate,
  cvDownloadNotificationTemplate,
  shortlistNotificationTemplate,
  certificateTemplate,
  bulkEmailTemplate,
  demoDoneTemplate,
};
