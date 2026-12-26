# ふたりの家計簿

iPhoneで使う2人用の家計簿です。月間と年間の予算、毎月の固定費、立替精算に対応します。

**公開デモは架空データで動きます。実際の支出を入力しないでください。** 再読み込み時に入力は消えます。デモはGoogleや家計簿APIに接続しません。

## 開発と確認

Node.js 24 で `npm ci` を実行します。

- `npm run dev` で開発用サーバーを起動します。
- `npm test` で計算、重複防止、アクセス制御などを検証します。
- `npm run build` で画面を dist、Apps Script と Worker を generated に出力します。
- `npm run preview` の起動後に `python tests/ui.py` で操作テストを実施できます。Python版PlaywrightとChromiumが必要です。

本番では専用の配信元を使い、秘密情報はサーバー側だけに設定します。GitHubにシートやログインの情報を保存しないでください。
