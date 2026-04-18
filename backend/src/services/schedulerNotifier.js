const nodemailer = require('nodemailer');

let transporter = null;

const isEmailConfigured = () =>
  Boolean(
    process.env.SMTP_HOST &&
    process.env.SMTP_PORT &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS
  );

const getTransporter = () => {
  if (transporter !== null) {
    return transporter;
  }

  if (!isEmailConfigured()) {
    console.log('[Email] SMTP config is missing. Notifications will be logged only.');
    transporter = false;
    return null;
  }

  const port = Number(process.env.SMTP_PORT);
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });

  return transporter || null;
};

const escapeHtml = (rawValue) =>
  String(rawValue || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const createEmailShell = ({ eyebrow, title, summary, body, footer }) => `
  <div style="margin:0;padding:24px;background:#f3f8fd;font-family:Segoe UI,Arial,sans-serif;color:#16304a;">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #d6e4f2;border-radius:18px;overflow:hidden;box-shadow:0 10px 30px rgba(22,48,74,0.08);">
      <div style="padding:28px 28px 20px;background:linear-gradient(135deg,#0c86df 0%,#36a6ff 100%);color:#ffffff;">
        <div style="font-size:12px;letter-spacing:0.16em;text-transform:uppercase;opacity:0.9;">${escapeHtml(eyebrow)}</div>
        <h1 style="margin:12px 0 8px;font-size:28px;line-height:1.2;">${escapeHtml(title)}</h1>
        <p style="margin:0;font-size:15px;line-height:1.6;opacity:0.95;">${escapeHtml(summary)}</p>
      </div>
      <div style="padding:28px;">
        ${body}
      </div>
      <div style="padding:0 28px 28px;color:#5d748c;font-size:13px;line-height:1.6;">
        ${footer}
      </div>
    </div>
  </div>
`;

const createListMarkup = (items, emptyLabel, accentColor) => {
  if (!items.length) {
    return `<li style="list-style:none;padding:12px 14px;border:1px dashed #d6e4f2;border-radius:12px;color:#5d748c;">${escapeHtml(emptyLabel)}</li>`;
  }

  return items.map((item) => `
    <li style="list-style:none;padding:12px 14px;border:1px solid #d6e4f2;border-radius:12px;background:#f9fcff;margin-bottom:10px;">
      <div style="display:flex;align-items:center;gap:10px;">
        <span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${accentColor};"></span>
        <span style="font-weight:600;color:#16304a;">${escapeHtml(item.originalName || item.videoId || 'Video')}</span>
      </div>
      ${item.errorMessage ? `<div style="margin-top:8px;color:#8b2c2c;font-size:13px;">${escapeHtml(item.errorMessage)}</div>` : ''}
    </li>
  `).join('');
};

const sendEmail = async ({ to, subject, text, html }) => {
  const emailTransporter = getTransporter();
  const canEmail = Boolean(emailTransporter);

  if (!canEmail) {
    console.log(`[Email][Notification] To: ${to}\nSubject: ${subject}\n${text}`);
    return { channel: 'log' };
  }

  try {
    await emailTransporter.sendMail({
      from: process.env.NOTIFICATION_EMAIL_FROM || process.env.SMTP_USER,
      to,
      subject,
      text,
      html
    });

    console.log(`[Email] Notification sent to ${to}: ${subject}`);
    return { channel: 'email' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[Email] Failed to send notification: ${message}`);
    console.log(`[Email][Notification fallback] To: ${to}\nSubject: ${subject}\n${text}`);
    return { channel: 'log' };
  }
};

const sendOtpVerificationEmail = async ({ email, otp, expiresInMinutes }) => {
  const subject = '[Video Processor] Your verification code';
  const text = [
    'Verify your email address for Video Processor.',
    `OTP: ${otp}`,
    `This code expires in ${expiresInMinutes} minute(s).`
  ].join('\n');

  const html = createEmailShell({
    eyebrow: 'Email Verification',
    title: 'Your OTP is ready',
    summary: `Use the 4-digit code below to verify ${email}.`,
    body: `
      <div style="text-align:center;padding:10px 0 20px;">
        <div style="display:inline-block;padding:16px 24px;border-radius:16px;background:#f1f8ff;border:1px solid #cae2f8;">
          <div style="font-size:13px;color:#5d748c;margin-bottom:8px;">Verification code</div>
          <div style="font-size:36px;letter-spacing:0.28em;font-weight:700;color:#0c86df;margin-left:0.28em;">${escapeHtml(otp)}</div>
        </div>
      </div>
      <p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#294663;">
        This code expires in <strong>${escapeHtml(expiresInMinutes)}</strong> minute(s). If you did not request this, you can ignore the email.
      </p>
    `,
    footer: 'Video Processor email verification'
  });

  return sendEmail({ to: email, subject, text, html });
};

const sendBatchStartedEmail = async ({ email, batchId, videos }) => {
  const fileNames = videos.map((video) => video.originalName || video._id);
  const subject = `[Video Processor] Conversion started for ${fileNames.length} video(s)`;
  const text = [
    'Your batch has started converting.',
    `Batch ID: ${batchId}`,
    'Videos:',
    ...fileNames.map((fileName) => `- ${fileName}`)
  ].join('\n');

  const html = createEmailShell({
    eyebrow: 'Conversion Started',
    title: 'Your videos are now processing',
    summary: `${fileNames.length} uploaded video(s) are queued for conversion.`,
    body: `
      <div style="margin-bottom:18px;padding:16px 18px;border-radius:14px;background:#f4fbff;border:1px solid #cae2f8;color:#294663;font-size:14px;">
        Batch ID: <strong>${escapeHtml(batchId)}</strong>
      </div>
      <h2 style="margin:0 0 14px;font-size:17px;color:#16304a;">Videos in this batch</h2>
      <ul style="padding:0;margin:0;">
        ${createListMarkup(videos, 'No videos were attached to this batch.', '#0c86df')}
      </ul>
    `,
    footer: 'We will send another email when every video in this batch reaches a final status.'
  });

  return sendEmail({ to: email, subject, text, html });
};

const sendBatchCompletedSummaryEmail = async ({ email, batchId, videos }) => {
  const completedVideos = videos.filter((video) => video.status === 'completed');
  const failedVideos = videos.filter((video) => video.status === 'failed');
  const cancelledVideos = videos.filter((video) => video.status === 'cancelled');

  const subject = `[Video Processor] Conversion summary for ${videos.length} video(s)`;
  const text = [
    'Your video batch has finished processing.',
    `Batch ID: ${batchId}`,
    `Completed: ${completedVideos.length}`,
    ...completedVideos.map((video) => `  - ${video.originalName}`),
    `Failed: ${failedVideos.length}`,
    ...failedVideos.map((video) => `  - ${video.originalName}${video.errorMessage ? ` (${video.errorMessage})` : ''}`),
    `Cancelled: ${cancelledVideos.length}`,
    ...cancelledVideos.map((video) => `  - ${video.originalName}`)
  ].join('\n');

  const html = createEmailShell({
    eyebrow: 'Batch Summary',
    title: 'Your conversion batch is complete',
    summary: `${completedVideos.length} completed, ${failedVideos.length} failed, ${cancelledVideos.length} cancelled.`,
    body: `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:22px;">
        <div style="padding:16px;border:1px solid #d9eadf;border-radius:14px;background:#f2fbf5;">
          <div style="font-size:13px;color:#4a7156;">Completed</div>
          <div style="margin-top:8px;font-size:28px;font-weight:700;color:#1a8b4c;">${completedVideos.length}</div>
        </div>
        <div style="padding:16px;border:1px solid #efd8d8;border-radius:14px;background:#fff7f7;">
          <div style="font-size:13px;color:#875353;">Failed</div>
          <div style="margin-top:8px;font-size:28px;font-weight:700;color:#d64545;">${failedVideos.length}</div>
        </div>
        <div style="padding:16px;border:1px solid #d6e4f2;border-radius:14px;background:#f7fbff;">
          <div style="font-size:13px;color:#5d748c;">Cancelled</div>
          <div style="margin-top:8px;font-size:28px;font-weight:700;color:#607990;">${cancelledVideos.length}</div>
        </div>
      </div>
      <div style="margin-bottom:20px;padding:16px 18px;border-radius:14px;background:#f4fbff;border:1px solid #cae2f8;color:#294663;font-size:14px;">
        Batch ID: <strong>${escapeHtml(batchId)}</strong>
      </div>
      <h2 style="margin:0 0 14px;font-size:17px;color:#16304a;">Completed</h2>
      <ul style="padding:0;margin:0 0 24px;">
        ${createListMarkup(completedVideos, 'No videos completed successfully.', '#21a15b')}
      </ul>
      <h2 style="margin:0 0 14px;font-size:17px;color:#16304a;">Failed</h2>
      <ul style="padding:0;margin:0 0 24px;">
        ${createListMarkup(failedVideos, 'No videos failed.', '#d64545')}
      </ul>
      <h2 style="margin:0 0 14px;font-size:17px;color:#16304a;">Cancelled</h2>
      <ul style="padding:0;margin:0;">
        ${createListMarkup(cancelledVideos, 'No videos were cancelled.', '#607990')}
      </ul>
    `,
    footer: 'Video Processor batch summary'
  });

  return sendEmail({ to: email, subject, text, html });
};

module.exports = {
  sendOtpVerificationEmail,
  sendBatchStartedEmail,
  sendBatchCompletedSummaryEmail
};
