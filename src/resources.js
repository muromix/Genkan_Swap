/**
 * Official contacts. This list is fixed on purpose: the AI must never supply it, because text
 * inside a scam message could make the AI present a fake site as "official".
 * 公式の相談先。詐欺メールの文章に誘導された AI が偽サイトを「公式」と出すことを防ぐため、
 * AI には作らせず、固定のリストを使います。
 */
export const OFFICIAL_RESOURCES = {
  en: [
    {
      name: 'FBI Internet Crime Complaint Center (IC3)',
      url: 'https://www.ic3.gov/',
      description: 'Report cyber-enabled crime in the United States, including business email compromise.'
    },
    {
      name: 'FTC ReportFraud',
      url: 'https://reportfraud.ftc.gov/',
      description: 'Report fraud and scams to the U.S. Federal Trade Commission.'
    }
  ],
  ja: [
    {
      name: '警察庁 サイバー事案に関する相談窓口',
      url: 'https://www.npa.go.jp/bureau/cyber/soudan.html',
      description: 'サイバー事案の通報・相談・情報提供。緊急のときは 110 番へ。'
    },
    {
      name: '消費者ホットライン（188）',
      url: 'https://www.caa.go.jp/policies/policy/local_cooperation/local_consumer_administration/hotline/',
      description: '身近な消費生活センターなどの相談窓口を案内します。'
    },
    {
      name: 'フィッシング対策協議会',
      url: 'https://www.antiphishing.jp/',
      description: 'フィッシングの疑いがあるメールや SMS を報告できます。'
    }
  ]
};
