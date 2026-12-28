const { afterEach, beforeEach, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const handler = require('./contact');

const MAILBOX = 'sunray.01@makoto0314.onmicrosoft.com';
const PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function mockRes() {
    return {
        statusCode: 0,
        headers: {},
        body: null,
        setHeader: function (key, value) {
            this.headers[key] = value;
        },
        status: function (code) {
            this.statusCode = code;
            return this;
        },
        json: function (payload) {
            this.body = payload;
            return this;
        },
    };
}

function validBody(overrides) {
    return Object.assign({
        name: '山田太郎',
        email: 'visitor@example.com',
        phone: '089-000-0000',
        subject: '製品について',
        message: '見積をお願いします。',
        honey: '',
    }, overrides || {});
}

function setGraphEnv() {
    process.env.MS_TENANT_ID = 'tenant-id';
    process.env.MS_CLIENT_ID = 'client-id';
    process.env.MS_CLIENT_SECRET = 'client-secret';
    delete process.env.MS_SENDER_EMAIL;
    process.env.CONTACT_TO_EMAIL = '511jasonlai@gmail.com';
    process.env.CONTACT_FROM_EMAIL = 'SUNRAY お問い合わせ <onboarding@resend.dev>';
    process.env.RESEND_API_KEY = 're_test';
}

function clearEnv() {
    delete process.env.MS_TENANT_ID;
    delete process.env.MS_CLIENT_ID;
    delete process.env.MS_CLIENT_SECRET;
    delete process.env.MS_SENDER_EMAIL;
    delete process.env.CONTACT_TO_EMAIL;
    delete process.env.CONTACT_FROM_EMAIL;
    delete process.env.RESEND_API_KEY;
}

describe('api/contact Microsoft Graph', function () {
    let originalFetch;
    let calls;

    beforeEach(function () {
        originalFetch = global.fetch;
        calls = [];
        handler.resetTokenCache();
        setGraphEnv();
        global.fetch = async function (url, options) {
            calls.push({ url: String(url), options: options || {} });
            if (String(url).indexOf('/oauth2/v2.0/token') !== -1) {
                return {
                    ok: true,
                    status: 200,
                    text: async function () {
                        return JSON.stringify({ access_token: 'graph-token', expires_in: 3600 });
                    },
                };
            }
            return {
                ok: true,
                status: 202,
                text: async function () { return ''; },
            };
        };
    });

    afterEach(function () {
        global.fetch = originalFetch;
        handler.resetTokenCache();
        clearEnv();
    });

    it('rejects non-POST requests', async function () {
        const res = mockRes();
        await handler({ method: 'GET' }, res);
        assert.equal(res.statusCode, 405);
        assert.equal(res.headers.Allow, 'POST');
        assert.equal(res.body.error, '許可されていないメソッドです。');
        assert.equal(calls.length, 0);
    });

    it('returns the Japanese config error when Graph credentials are missing', async function () {
        delete process.env.MS_CLIENT_SECRET;
        const res = mockRes();
        await handler({ method: 'POST', body: validBody() }, res);
        assert.equal(res.statusCode, 500);
        assert.equal(res.body.error, 'ただいまフォームから送信できません。お手数ですが、お電話（089-907-8580）にてご連絡ください。');
        assert.equal(calls.length, 0);
    });

    it('does not send mail when the honeypot is filled', async function () {
        const res = mockRes();
        await handler({ method: 'POST', body: validBody({ honey: 'bot' }) }, res);
        assert.equal(res.statusCode, 200);
        assert.deepEqual(res.body, { ok: true });
        assert.equal(calls.length, 0);
    });

    it('requires the same fields as the contact form', async function () {
        const res = mockRes();
        await handler({ method: 'POST', body: validBody({ name: '' }) }, res);
        assert.equal(res.statusCode, 400);
        assert.equal(res.body.error, '必須項目を入力してください。');
    });

    it('rejects an invalid visitor email', async function () {
        const res = mockRes();
        await handler({ method: 'POST', body: validBody({ email: 'not-an-email' }) }, res);
        assert.equal(res.statusCode, 400);
        assert.equal(res.body.error, 'メールアドレスの形式が正しくありません。');
    });

    it('sends through Microsoft Graph to the Microsoft 365 mailbox, not Gmail or Resend', async function () {
        const res = mockRes();
        await handler({
            method: 'POST',
            body: validBody({
                name: '山田<script>',
                message: '本文\n2行目',
                attachments: [{ filename: 'pool.png', content: PIXEL_PNG }],
            }),
        }, res);

        assert.equal(res.statusCode, 200);
        assert.deepEqual(res.body, { ok: true });
        assert.equal(calls.length, 2);

        assert.equal(calls[0].url, 'https://login.microsoftonline.com/tenant-id/oauth2/v2.0/token');
        assert.equal(calls[0].options.method, 'POST');
        assert.match(String(calls[0].options.body), /grant_type=client_credentials/);
        assert.match(String(calls[0].options.body), /scope=https%3A%2F%2Fgraph.microsoft.com%2F.default/);
        assert.doesNotMatch(String(calls[0].url), /resend/i);

        assert.equal(
            calls[1].url,
            'https://graph.microsoft.com/v1.0/users/' + encodeURIComponent(MAILBOX) + '/sendMail'
        );
        assert.equal(calls[1].options.headers.Authorization, 'Bearer graph-token');

        const payload = JSON.parse(calls[1].options.body);
        assert.equal(payload.message.toRecipients[0].emailAddress.address, MAILBOX);
        assert.equal(payload.message.replyTo[0].emailAddress.address, 'visitor@example.com');
        assert.equal(payload.message.from.emailAddress.address, MAILBOX);
        assert.equal(payload.message.subject, '【SUNRAY】お問い合わせ：製品について');
        assert.match(payload.message.body.content, /お名前/);
        assert.match(payload.message.body.content, /山田&lt;script&gt;/);
        assert.match(payload.message.body.content, /メールアドレス/);
        assert.match(payload.message.body.content, /電話番号/);
        assert.match(payload.message.body.content, /お問い合わせ内容/);
        assert.match(payload.message.body.content, /内容（本文）/);
        assert.match(payload.message.body.content, /本文<br>2行目/);
        assert.equal(payload.message.attachments[0]['@odata.type'], '#microsoft.graph.fileAttachment');
        assert.equal(payload.message.attachments[0].name, 'pool.png');
        assert.equal(payload.message.attachments[0].contentType, 'image/png');
        assert.equal(payload.message.attachments[0].contentBytes, PIXEL_PNG);
        assert.equal(JSON.stringify(payload).indexOf('511jasonlai@gmail.com'), -1);
        assert.equal(JSON.stringify(payload).indexOf('onboarding@resend.dev'), -1);
    });

    it('returns the Japanese send error when Graph rejects the message', async function () {
        global.fetch = async function (url) {
            if (String(url).indexOf('/oauth2/v2.0/token') !== -1) {
                return {
                    ok: true,
                    status: 200,
                    text: async function () {
                        return JSON.stringify({ access_token: 'graph-token', expires_in: 3600 });
                    },
                };
            }
            return {
                ok: false,
                status: 403,
                text: async function () { return '{"error":{"code":"ErrorAccessDenied"}}'; },
            };
        };

        const res = mockRes();
        await handler({ method: 'POST', body: validBody() }, res);
        assert.equal(res.statusCode, 502);
        assert.equal(res.body.error, '送信に失敗しました。しばらくしてから再度お試しいただくか、お電話（089-907-8580）にてご連絡ください。');
    });

    it('keeps the existing attachment limits', async function () {
        const tooMany = mockRes();
        await handler({
            method: 'POST',
            body: validBody({
                attachments: [
                    { filename: 'a.png', content: PIXEL_PNG },
                    { filename: 'b.png', content: PIXEL_PNG },
                    { filename: 'c.png', content: PIXEL_PNG },
                    { filename: 'd.png', content: PIXEL_PNG },
                ],
            }),
        }, tooMany);
        assert.equal(tooMany.statusCode, 400);
        assert.equal(tooMany.body.error, '添付ファイルは3枚までです。');

        const badExt = mockRes();
        await handler({
            method: 'POST',
            body: validBody({
                attachments: [{ filename: 'notes.pdf', content: PIXEL_PNG }],
            }),
        }, badExt);
        assert.equal(badExt.statusCode, 400);
        assert.equal(badExt.body.error, '添付できる画像は .jpg .jpeg .gif .png のみです。');
    });
});
