const TOKEN_HOST = 'https://login.microsoftonline.com';
const GRAPH_HOST = 'https://graph.microsoft.com';
const GRAPH_SCOPE = 'https://graph.microsoft.com/.default';
const MAILBOX = 'sunray.01@makoto0314.onmicrosoft.com';
const MAX_ATTACHMENTS = 3;
const MAX_BYTES = 3 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.gif', '.png']);
const CONTENT_TYPES = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.png': 'image/png',
};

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

let cachedToken = null;
let cachedTokenExpiresAt = 0;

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

function graphConfig() {
    const tenantId = trimmedString(process.env.MS_TENANT_ID);
    const clientId = trimmedString(process.env.MS_CLIENT_ID);
    const clientSecret = trimmedString(process.env.MS_CLIENT_SECRET);
    const sender = trimmedString(process.env.MS_SENDER_EMAIL) || MAILBOX;
    if (!tenantId || !clientId || !clientSecret) return null;
    if (!isValidEmail(sender)) return null;
    return {
        tenantId: tenantId,
        clientId: clientId,
        clientSecret: clientSecret,
        sender: sender,
    };
}

function resetTokenCache() {
    cachedToken = null;
    cachedTokenExpiresAt = 0;
}

async function getAccessToken(config) {
    const now = Date.now();
    if (cachedToken && now < cachedTokenExpiresAt) return cachedToken;

    const body = new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        scope: GRAPH_SCOPE,
        grant_type: 'client_credentials',
    });

    const response = await fetch(
        TOKEN_HOST + '/' + encodeURIComponent(config.tenantId) + '/oauth2/v2.0/token',
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
            signal: AbortSignal.timeout(10000),
        }
    );

    const detail = await response.text();
    if (!response.ok) {
        console.error('Microsoft token error', response.status, String(detail).slice(0, 2000));
        throw new Error('token');
    }

    let payload;
    try {
        payload = JSON.parse(detail);
    } catch (err) {
        console.error('Microsoft token response was not JSON');
        throw new Error('token');
    }

    const token = trimmedString(payload && payload.access_token);
    if (!token) {
        console.error('Microsoft token response missing access_token');
        throw new Error('token');
    }

    const expiresIn = Number(payload.expires_in);
    const ttlMs = Number.isFinite(expiresIn) && expiresIn > 60 ? (expiresIn - 60) * 1000 : 60 * 1000;
    cachedToken = token;
    cachedTokenExpiresAt = now + ttlMs;
    return token;
}

function buildGraphMessage(fields, sender) {
    const message = {
        subject: '【SUNRAY】お問い合わせ：' + fields.subject.replace(/[\r\n]+/g, ' '),
        body: {
            contentType: 'HTML',
            content: buildHtml(fields),
        },
        from: {
            emailAddress: {
                address: sender,
                name: 'SUNRAY お問い合わせ',
            },
        },
        toRecipients: [
            {
                emailAddress: {
                    address: MAILBOX,
                },
            },
        ],
        replyTo: [
            {
                emailAddress: {
                    address: fields.email,
                    name: fields.name,
                },
            },
        ],
    };

    if (fields.attachments.length) {
        message.attachments = fields.attachments.map(function (file) {
            return {
                '@odata.type': '#microsoft.graph.fileAttachment',
                name: file.filename,
                contentType: CONTENT_TYPES[extensionOf(file.filename)] || 'application/octet-stream',
                contentBytes: file.content,
            };
        });
    }

    return {
        message: message,
        saveToSentItems: true,
    };
}

async function sendGraphMail(config, token, payload) {
    const response = await fetch(
        GRAPH_HOST + '/v1.0/users/' + encodeURIComponent(config.sender) + '/sendMail',
        {
            method: 'POST',
            headers: {
                Authorization: 'Bearer ' + token,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(15000),
        }
    );

    if (response.status !== 202) {
        const detail = await response.text();
        console.error('Microsoft Graph sendMail error', response.status, String(detail).slice(0, 2000));
        throw new Error('send');
    }
}

async function handler(req, res) {
    if (!req || req.method !== 'POST') {
        if (res && typeof res.setHeader === 'function') res.setHeader('Allow', 'POST');
        return fail(res, 405, ERRORS.method);
    }

    const config = graphConfig();
    if (!config) {
        console.error('Microsoft Graph mail is not configured');
        return fail(res, 500, ERRORS.config);
    }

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

    try {
        const token = await getAccessToken(config);
        await sendGraphMail(config, token, buildGraphMessage(fields, config.sender));
        return sendJson(res, 200, { ok: true });
    } catch (err) {
        console.error('Microsoft Graph request failed', err && err.message ? err.message : err);
        return fail(res, 502, ERRORS.send);
    }
}

module.exports = handler;
module.exports.resetTokenCache = resetTokenCache;
module.exports.MAILBOX = MAILBOX;
