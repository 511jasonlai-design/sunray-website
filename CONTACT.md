# お問い合わせフォーム（Microsoft 365）

`contact.html` は JSON を `/api/contact` に送ります。`api/contact.js` は Microsoft Graph の client credentials で、会社テナントのメールボックスから問い合わせメールを送ります。Resend と SMTP のユーザー名／パスワード認証は使いません。

受信先は常に `sunray.01@makoto0314.onmicrosoft.com` です。`CONTACT_TO_EMAIL` では変更できません。

本番のフォームを切り替える前に、下の Microsoft Entra / Microsoft 365 設定と Vercel の環境変数を済ませてください。資格情報がない状態で切り替えると、問い合わせ送信は失敗します。

## Microsoft Entra / Microsoft 365 の設定

会社の Microsoft 365 管理者（Global Administrator など、アプリ登録と管理者の同意ができる人）が行います。

1. [Microsoft Entra 管理センター](https://entra.microsoft.com/) を開く。
2. **アプリの登録** → **新規登録**。
   - 名前の例: `SUNRAY website contact`
   - サポートされているアカウントの種類: **この組織ディレクトリのみに含まれるアカウント**
   - リダイレクト URI は不要（サーバー間の client credentials のため）
3. 登録後の **概要** から次を控える。
   - **アプリケーション (クライアント) ID** → Vercel の `MS_CLIENT_ID`
   - **ディレクトリ (テナント) ID** → Vercel の `MS_TENANT_ID`
4. **証明書とシークレット** → **新しいクライアント シークレット**。表示された **値** を控える（あとから再表示できません）→ Vercel の `MS_CLIENT_SECRET`
5. **API のアクセス許可** → **アクセス許可の追加** → **Microsoft Graph** → **アプリケーションの許可** → `Mail.Send` を追加する。委任された許可の `Mail.Send` ではないこと。
6. **\<テナント名\> に管理者の同意を与えます** を押し、状態が **付与済み** になることを確認する。
7. 送信に使うメールボックスを決める。既定は受信先と同じ `sunray.01@makoto0314.onmicrosoft.com`。このアドレスは会社テナント内の、メールが使えるユーザー メールボックス（または共有メールボックス）である必要がある。
8. 推奨: アプリがテナント内の他のメールボックスとしても送れてしまわないよう、Exchange Online でこのアプリの送信を上記メールボックスだけに制限する（Application Access Policy、または Exchange の RBAC for Applications）。

SMTP AUTH やメールボックスのパスワードは不要です。

## Vercel の環境変数

対象は本番（Production）。Preview でもフォームを試すなら同じ値を入れる。値を変えたあとは **再デプロイが必要** です。環境変数の変更だけでは、すでに動いている関数には反映されません。

### 追加する

| 変数名 | 値 |
| --- | --- |
| `MS_TENANT_ID` | Entra のディレクトリ (テナント) ID |
| `MS_CLIENT_ID` | Entra のアプリケーション (クライアント) ID |
| `MS_CLIENT_SECRET` | クライアント シークレットの値。コードやチャットに書かない |
| `MS_SENDER_EMAIL` | 省略可。省略時は `sunray.01@makoto0314.onmicrosoft.com`。別の送信メールボックスを使うときだけ、そのテナント内アドレスを入れる |

### 削除する

| 変数名 | 理由 |
| --- | --- |
| `RESEND_API_KEY` | Resend は使わない |
| `CONTACT_TO_EMAIL` | 受信先はコードで Microsoft 365 のアドレスに固定。本番に `511jasonlai@gmail.com` が残っていても、この変数は読まない。混乱を避けるため削除する |
| `CONTACT_FROM_EMAIL` | Resend 用の差出人。Graph 送信では使わない。差出人は `MS_SENDER_EMAIL`（未設定なら上記 Microsoft メールボックス） |

このコードは `CONTACT_TO_EMAIL` を読みません。受信先は常に `sunray.01@makoto0314.onmicrosoft.com` です。

## 切り替え手順

1. 上の Entra 設定を完了する。
2. Vercel に `MS_TENANT_ID`、`MS_CLIENT_ID`、`MS_CLIENT_SECRET` を追加する。必要なら `MS_SENDER_EMAIL` も追加する。
3. `RESEND_API_KEY`、`CONTACT_TO_EMAIL`、`CONTACT_FROM_EMAIL` を削除する。
4. この変更を本番へ載せる再デプロイを行う。資格情報が揃う前に本番を切り替えない。
5. 切り替え後、サイトの問い合わせフォームからテストする。受信は `sunray.01@makoto0314.onmicrosoft.com` で確認する。返信すると、訪問者が入力したメールアドレス宛になる。
