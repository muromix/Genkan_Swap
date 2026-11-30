/**
 * Realistic suspicious message samples for 1-click evaluation (EN & JA).
 * ワンクリック検証用の不審メッセージ見本（英語・日本語）。
 */
export const DEMO_SAMPLES = {
  en_bec: {
    id: 'en_bec',
    lang: 'en',
    labelEn: 'EN: Invoice Wire-Change (BEC)',
    labelJa: '英語: 振込先変更詐欺 (BEC)',
    text: `From: billing-update@apex-supply-co.com
To: Kenji Sato <k.sato@midori-logistics.jp>
Subject: URGENT: Updated Wire Instructions for Invoice #INV-2026-8841

Hi Kenji,
Please note that Apex Supply Co. has switched our primary receiving bank. For the outstanding balance of $14,850.00 due tomorrow by 3:00 PM, please wire funds to our new account instead of the usual MUFG account:
Bank: First Metro Trust
Account: 4491-8820-113
Routing: 021000021
Do not reply to the old thread as our accounting inbox is undergoing maintenance. Confirm once sent.
- David Miller, Controller`
  },
  en_delivery: {
    id: 'en_delivery',
    lang: 'en',
    labelEn: 'EN: Urgent Customs / Parcel Fee',
    labelJa: '英語: 関税・再配達フィッシング',
    text: `From: notifications@dhl-express-clearance-notice.net
To: Emily Chen <emily.chen@northstar-design.com>
Subject: Action Required: Package #JD0146000092817 Held at Customs

Dear Emily Chen,
Your shipment addressed to 742 Evergreen Terrace, Apt 4B, Seattle, WA 98101 cannot be delivered due to an unpaid customs handling fee of $38.50.
To avoid return to sender within 12 hours, pay immediately via our secure portal: https://dhl-fee-verify-pay.example/track/JD0146000092817
Contact support at +1-206-555-0194 if you have questions.`
  },
  ja_invoice: {
    id: 'ja_invoice',
    lang: 'ja',
    labelEn: 'JA: Invoice Bank-Change Scam',
    labelJa: '日本語: 振込先変更の請求詐欺',
    text: `差出人: keiri-info@apex-billing-update.jp
宛先: 株式会社ミドリ商事 経理部 佐藤健二様
件名: 【至急】請求書（No. INV-2026-0412）振込先口座変更のお願い

いつも大変お世話になっております。株式会社アペックスの高橋です。
先日お送りいたしました請求書（No. INV-2026-0412、ご請求金額 1,280,000円）につきまして、弊社経理システムの変更に伴い振込先口座が変更となりました。
恐れ入りますが、本日15時までに以下の新口座へお振込みをお願いいたします。
みずほ銀行 新宿支店 普通 1234567 カ）アペックス
※旧口座にはお振込みにならないようご注意ください。本件はシステム移行中のため、従来のメールスレッドではなく本メールへ直接ご返信ください。`
  }
};
