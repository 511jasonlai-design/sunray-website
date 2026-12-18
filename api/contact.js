const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_TO = 'sunray.01@makoto0314.onmicrosoft.com';
const DEFAULT_FROM = 'SUNRAY お問い合わせ <onboarding@resend.dev>';
const MAX_ATTACHMENTS = 3;
const MAX_BYTES = 3 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.gif', '.png']);

const ERRORS = {
    method: '許可されていないメソッドです。',
    config: 'ただいまフォームから送信できません。お手数ですが、お電話（089-907-8580）にてご連絡ください。',
    body: '送信内容を読み取れませんでした。',
    required: '必須項目を入力してください。',
    email: 'メールアドレスの形式が正しくありません。',
    attachments: '添付ファイルの形式が正しくありません。',
    tooMany: '添付ファイルは3枚までです。',
    extension: '添付できる画像は .jpg .jpeg .gif .png のみです。',
    unreadable: '添付ファイルを読み取れませんでした。',
    fileSize: '1枚あたり3MBを超えるファイルは送信できません。',
    totalSize: '添付ファイルの合計は3MB以下にしてください。',
    tooLong: '入力内容が長すぎます。文字数を減らして再度お試しください。',
    send: '送信に失敗しました。しばらくしてから再度お試しいただくか、お電話（089-907-8580）にてご連絡ください。',
};

function sendJson(res, status, payload) {
    res.status(status).json(payload);
}

function fail(res, status, error) {
    sendJson(res, status, { ok: false, error: error });
}

function readBody(req) {
    const raw = req.body;
    if (raw == null || raw === '') return {};
    if (typeof raw === 'string' || Buffer.isBuffer(raw)) {
        const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : raw;
        if (!String(text).trim()) return {};
        return JSON.parse(text);
    }
    if (typeof raw === 'object') return raw;
    return null;
}

function trimmedString(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function isHoneypotTripped(value) {
    if (value == null) return false;
    if (typeof value === 'string') return value.trim() !== '';
    return true;
}

function isValidEmail(email) {
    if (!email || email.length > 320) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function extensionOf(filename) {
    const lower = filename.toLowerCase();
    const dot = lower.lastIndexOf('.');
    return dot >= 0 ? lower.slice(dot) : '';
}

function safeFilename(value) {
    if (typeof value !== 'string') return '';
    const base = value.replace(/\\/g, '/').split('/').pop() || '';
    const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (!cleaned || cleaned === '.' || cleaned === '..' || cleaned.length > 255) return '';
    return cleaned;
}

function decodeBase64(content) {
    if (typeof content !== 'string') return null;
    const cleaned = content.replace(/\s+/g, '');
    if (!cleaned || cleaned.length % 4 !== 0) return null;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return null;
    const buf = Buffer.from(cleaned, 'base64');
    if (!buf.length) return null;
    if (buf.toString('base64') !== cleaned) return null;
    return { content: cleaned, bytes: buf.length };
}

function normalizeAttachments(value) {
    if (value == null) return { attachments: [] };
    if (!Array.isArray(value)) return { error: ERRORS.attachments };
    if (value.length > MAX_ATTACHMENTS) return { error: ERRORS.tooMany };

    const attachments = [];
    let total = 0;

    for (const item of value) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            return { error: ERRORS.attachments };
        }
        const filename = safeFilename(item.filename);
        if (!filename) return { error: ERRORS.attachments };
        if (!ALLOWED_EXTENSIONS.has(extensionOf(filename))) return { error: ERRORS.extension };

        const decoded = decodeBase64(item.content);
        if (!decoded) return { error: ERRORS.unreadable };
        if (decoded.bytes > MAX_BYTES) return { error: ERRORS.fileSize };
        total += decoded.bytes;
        if (total > MAX_BYTES) return { error: ERRORS.totalSize };

        attachments.push({ filename: filename, content: decoded.content });
    }

    return { attachments: attachments };
}

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeWithBreaks(value) {
    return escapeHtml(value).replace(/\r\n|\r|\n/g, '<br>');
}

function formatAttachments(attachments) {
    if (!attachments.length) return 'なし';
    const names = attachments.map(function (file) { return file.filename; }).join('、');
    return attachments.length + '件（' + names + '）';
}

function buildText(fields) {
    return [
        'ホームページよりお問い合わせがありました。',
        '',
        'お名前: ' + fields.name,
        'メールアドレス: ' + fields.email,
        '電話番号: ' + (fields.phone || '未入力'),
        'お問い合わせ内容: ' + fields.subject,
        '',
        '内容（本文）:',
        fields.message,
        '',
        '添付ファイル: ' + formatAttachments(fields.attachments),
    ].join('\n');
}

function buildHtml(fields) {
    const rows = [
        ['お名前', fields.name],
        ['メールアドレス', fields.email],
        ['電話番号', fields.phone || '未入力'],
        ['お問い合わせ内容', fields.subject],
        ['内容（本文）', fields.message],
        ['添付ファイル', formatAttachments(fields.attachments)],
    ];
    const body = rows.map(function (row) {
        return '<tr><th align="left" style="vertical-align:top;padding:8px 12px;background:#f4f8fb;">'
            + escapeHtml(row[0])
            + '</th><td style="padding:8px 12px;">'
            + escapeWithBreaks(row[1])
            + '</td></tr>';
    }).join('');

    return '<div><p>ホームページよりお問い合わせがありました。</p>'
        + '<table cellpadding="0" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#d0d7de;">'
        + body
        + '</table></div>';
}

module.exports = async function handler(req, res) {
    if (!req || req.method !== 'POST') {
        if (res && typeof res.setHeader === 'function') res.setHeader('Allow', 'POST');
        return fail(res, 405, ERRORS.method);
    }

    const apiKey = trimmedString(process.env.RESEND_API_KEY);
    if (!apiKey) {
        console.error('RESEND_API_KEY is not set');
        return fail(res, 500, ERRORS.config);
    }

    const toEmail = trimmedString(process.env.CONTACT_TO_EMAIL) || DEFAULT_TO;
    const fromEmail = trimmedString(process.env.CONTACT_FROM_EMAIL) || DEFAULT_FROM;

    let body;
    try {
        body = readBody(req);
    } catch (err) {
        console.error('Contact form JSON parse failed', err);
        return fail(res, 400, ERRORS.body);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return fail(res, 400, ERRORS.body);
    }

    if (isHoneypotTripped(body.honey)) {
        return sendJson(res, 200, { ok: true });
    }

    const name = trimmedString(body.name);
    const email = trimmedString(body.email);
    const phone = trimmedString(body.phone);
    const subject = trimmedString(body.subject);
    const message = trimmedString(body.message);

    if (!name || !email || !subject || !message) {
        return fail(res, 400, ERRORS.required);
    }
    if (name.length > 200 || email.length > 320 || phone.length > 50 || subject.length > 200 || message.length > 10000) {
        return fail(res, 400, ERRORS.tooLong);
    }
    if (!isValidEmail(email)) {
        return fail(res, 400, ERRORS.email);
    }

    const normalized = normalizeAttachments(body.attachments);
    if (normalized.error) return fail(res, 400, normalized.error);
    const attachments = normalized.attachments;

    const fields = {
        name: name,
        email: email,
        phone: phone,
        subject: subject,
        message: message,
        attachments: attachments,
    };

    const payload = {
        from: fromEmail,
        to: [toEmail],
        reply_to: email,
        subject: '【SUNRAY】お問い合わせ：' + subject.replace(/[\r\n]+/g, ' '),
        text: buildText(fields),
        html: buildHtml(fields),
    };
    if (attachments.length) {
        payload.attachments = attachments.map(function (file) {
            return { filename: file.filename, content: file.content };
        });
    }

    try {
        const response = await fetch(RESEND_ENDPOINT, {
            method: 'POST',
            headers: {
                Authorization: 'Bearer ' + apiKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(15000),
        });

        if (!response.ok) {
            const detail = await response.text();
            console.error('Resend API error', response.status, String(detail).slice(0, 2000));
            return fail(res, 502, ERRORS.send);
        }

        return sendJson(res, 200, { ok: true });
    } catch (err) {
        console.error('Resend request failed', err);
        return fail(res, 502, ERRORS.send);
    }
};
