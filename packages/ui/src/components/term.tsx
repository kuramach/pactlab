import type { ReactNode } from 'react';
import { cn } from '../utils';

/**
 * Plain-language expansions for every abbreviation the product shows. Kept in
 * one place so each term reads the same everywhere.
 */
export const GLOSSARY: Readonly<Record<string, string>> = {
  ARR: 'Annual recurring revenue — recurring subscription revenue for a year (MRR × 12).',
  MRR: 'Monthly recurring revenue — subscription revenue billed each month, excluding one-off charges.',
  ARPA: 'Average revenue per account — MRR divided by the number of paying customers.',
  ARPU: 'Average revenue per user — recurring revenue divided by the number of users.',
  ACV: 'Annual contract value — the yearly value of a customer contract.',
  CAC: 'Customer acquisition cost — sales and marketing spend to win one new customer.',
  LTV: 'Customer lifetime value — the gross profit a customer brings over their whole relationship.',
  FX: 'Foreign exchange — converting between currencies at a recorded rate.',
  NRR: 'Net revenue retention — revenue kept from existing customers after upgrades, downgrades and churn.',
  GRR: 'Gross revenue retention — revenue kept from existing customers before any upgrades.',
  EV: 'Enterprise value — the value of the whole business, before cash and debt.',
  DCF: 'Discounted cash flow — values a business from its future cash flows, discounted to today.',
  LBO: 'Leveraged buyout — an acquisition funded largely with debt, typical of private-equity take-privates.',
  MOIC: 'Multiple on invested capital — how many times the equity invested comes back at exit.',
  IRR: 'Internal rate of return — the annualised return on the equity invested.',
  EBITDA: 'Earnings before interest, taxes, depreciation and amortisation — a proxy for operating cash profit.',
  FCF: 'Free cash flow — cash left after operating costs and investment.',
  EPS: 'Earnings per share.',
  LOI: 'Letter of intent — a non-binding offer that sets out the main deal terms.',
  KPI: 'Key performance indicator.',
  SaaS: 'Software as a service — software sold by subscription.',
  'M&A': 'Mergers and acquisitions.',
  SBOM: 'Software bill of materials — the list of components and licences inside the code.',
  OSS: 'Open-source software.',
  CSV: 'Comma-separated values — a spreadsheet export format.',
  API: 'Application programming interface — a direct, automated connection to another system.',
  SSO: 'Single sign-on — signing in with your company account.',
  AI: 'Artificial intelligence — here, Claude drafting cited findings for human review.',
  AWS: 'Amazon Web Services — the cloud platform Pactlab runs on.',
  NDA: 'Non-disclosure agreement — a contract to keep shared information confidential.',
  HR: 'Human resources — employee, pay and performance information.',
  UTC: 'Coordinated Universal Time — the time standard used for every timestamp.',
  VDR: 'Virtual data room — the secure site where a seller shares documents.',
  ESOP: 'Employee share ownership plan.',
  YoY: 'Year over year — compared with the same month a year earlier.',
  // Pactlab's own words (T-213e, review item 13): kept where they are precise, explained on hover.
  Drag: 'A finding that lowers the price or hardens the terms if it is accepted. It is priced before it is accepted.',
  Cushion: 'A finding that confirms value. It never raises the price.',
  'Pre-Diligence': 'The first phase: deciding whether a pact is worth full diligence.',
  'Post-Close': 'After the purchase closes: keeping what was bought and following up what was found.',
  Sextant: 'Pactlab’s valuation: scenarios, priced risks and the bridge from the asking price to a value.',
  QoE: 'Quality of earnings — how much of the reported profit is real and repeatable.',
};

/** The same explanations in German, French and Japanese (machine-made, flagged for native review). */
export const GLOSSARY_TRANSLATIONS: Readonly<Record<'de' | 'fr' | 'ja', Readonly<Record<keyof typeof GLOSSARY & string, string>>>> = {
  de: {
    ARR: 'Jährlich wiederkehrender Umsatz — wiederkehrender Abonnementumsatz eines Jahres (MRR × 12).',
    MRR: 'Monatlich wiederkehrender Umsatz — monatlich abgerechneter Abonnementumsatz, ohne Einmalbeträge.',
    ARPA: 'Durchschnittlicher Umsatz je Kunde — MRR geteilt durch die Zahl zahlender Kunden.',
    ARPU: 'Durchschnittlicher Umsatz je Nutzer — wiederkehrender Umsatz geteilt durch die Zahl der Nutzer.',
    ACV: 'Jährlicher Vertragswert — der Jahreswert eines Kundenvertrags.',
    CAC: 'Kundengewinnungskosten — Vertriebs- und Marketingausgaben für einen neuen Kunden.',
    LTV: 'Kundenwert über die Laufzeit — der Rohertrag eines Kunden über die gesamte Beziehung.',
    FX: 'Devisen — Umrechnung zwischen Währungen zu einem erfassten Kurs.',
    NRR: 'Nettoumsatzbindung — von Bestandskunden gehaltener Umsatz nach Erweiterungen, Herabstufungen und Abgängen.',
    GRR: 'Bruttoumsatzbindung — von Bestandskunden gehaltener Umsatz vor Erweiterungen.',
    EV: 'Unternehmenswert — der Wert des ganzen Unternehmens, vor Barmitteln und Schulden.',
    DCF: 'Discounted Cashflow — bewertet ein Unternehmen aus seinen künftigen, auf heute abgezinsten Zahlungsströmen.',
    LBO: 'Leveraged Buyout — eine weitgehend fremdfinanzierte Übernahme, typisch für Private Equity.',
    MOIC: 'Multiple auf das investierte Kapital — wie oft das eingesetzte Eigenkapital beim Ausstieg zurückkommt.',
    IRR: 'Interner Zinsfuß — die jährliche Rendite auf das eingesetzte Eigenkapital.',
    EBITDA: 'Ergebnis vor Zinsen, Steuern und Abschreibungen — eine Näherung für den operativen Cash-Gewinn.',
    FCF: 'Freier Cashflow — verbleibende Mittel nach Betriebskosten und Investitionen.',
    EPS: 'Gewinn je Aktie.',
    LOI: 'Absichtserklärung — ein unverbindliches Angebot mit den wesentlichen Bedingungen.',
    KPI: 'Leistungskennzahl.',
    SaaS: 'Software as a Service — Software im Abonnement.',
    'M&A': 'Fusionen und Übernahmen.',
    SBOM: 'Software-Stückliste — die Komponenten und Lizenzen im Code.',
    OSS: 'Open-Source-Software.',
    CSV: 'Kommagetrennte Werte — ein Tabellen-Exportformat.',
    API: 'Programmierschnittstelle — eine direkte, automatische Verbindung zu einem anderen System.',
    SSO: 'Single Sign-on — Anmeldung mit dem Firmenkonto.',
    AI: 'Künstliche Intelligenz — hier Claude, das zitierte Entwürfe schreibt, die ein Mensch prüft.',
    AWS: 'Amazon Web Services — die Cloud-Plattform, auf der Pactlab läuft.',
    NDA: 'Vertraulichkeitsvereinbarung — ein Vertrag, geteilte Informationen vertraulich zu halten.',
    HR: 'Personalwesen — Angaben zu Mitarbeitenden, Vergütung und Leistung.',
    UTC: 'Koordinierte Weltzeit — der Zeitstandard für gespeicherte Zeitpunkte.',
    VDR: 'Virtueller Datenraum — die sichere Website, über die ein Verkäufer Dokumente teilt.',
    ESOP: 'Mitarbeiterbeteiligungsprogramm.',
    YoY: 'Gegenüber dem Vorjahr — verglichen mit demselben Monat ein Jahr zuvor.',
    Drag: 'Ein Befund, der den Preis senkt oder die Bedingungen verschärft, wenn er akzeptiert wird. Er wird vorher bepreist.',
    Cushion: 'Ein Befund, der Wert bestätigt. Er erhöht nie den Preis.',
    'Pre-Diligence': 'Die erste Phase: Entscheidung, ob ein Pact eine volle Due Diligence wert ist.',
    'Post-Close': 'Nach dem Closing: das Gekaufte sichern und Befunde nachverfolgen.',
    Sextant: 'Die Bewertung von Pactlab: Szenarien, bepreiste Risiken und die Überleitung vom Angebotspreis zum Wert.',
    QoE: 'Qualität der Erträge — wie viel des ausgewiesenen Gewinns echt und wiederholbar ist.',
  },
  fr: {
    ARR: 'Revenu récurrent annuel — revenu d’abonnement récurrent sur un an (MRR × 12).',
    MRR: 'Revenu récurrent mensuel — revenu d’abonnement facturé chaque mois, hors frais ponctuels.',
    ARPA: 'Revenu moyen par compte — MRR divisé par le nombre de clients payants.',
    ARPU: 'Revenu moyen par utilisateur — revenu récurrent divisé par le nombre d’utilisateurs.',
    ACV: 'Valeur annuelle du contrat — la valeur annuelle d’un contrat client.',
    CAC: 'Coût d’acquisition client — dépenses commerciales et marketing pour gagner un client.',
    LTV: 'Valeur vie client — la marge brute apportée par un client sur toute la relation.',
    FX: 'Change — conversion entre devises à un taux enregistré.',
    NRR: 'Rétention nette du revenu — revenu conservé auprès des clients existants après hausses, baisses et départs.',
    GRR: 'Rétention brute du revenu — revenu conservé auprès des clients existants avant toute hausse.',
    EV: 'Valeur d’entreprise — la valeur de toute l’entreprise, avant trésorerie et dette.',
    DCF: 'Flux de trésorerie actualisés — valorise une entreprise à partir de ses flux futurs ramenés à aujourd’hui.',
    LBO: 'Rachat à effet de levier — une acquisition financée en grande partie par la dette, typique du capital-investissement.',
    MOIC: 'Multiple du capital investi — combien de fois les fonds propres investis reviennent à la sortie.',
    IRR: 'Taux de rendement interne — le rendement annualisé des fonds propres investis.',
    EBITDA: 'Résultat avant intérêts, impôts, dépréciations et amortissements — une approximation du bénéfice d’exploitation en trésorerie.',
    FCF: 'Flux de trésorerie disponible — la trésorerie restante après coûts d’exploitation et investissements.',
    EPS: 'Bénéfice par action.',
    LOI: 'Lettre d’intention — une offre non contraignante qui fixe les principales conditions.',
    KPI: 'Indicateur clé de performance.',
    SaaS: 'Logiciel en tant que service — logiciel vendu par abonnement.',
    'M&A': 'Fusions et acquisitions.',
    SBOM: 'Nomenclature logicielle — la liste des composants et licences du code.',
    OSS: 'Logiciel open source.',
    CSV: 'Valeurs séparées par des virgules — un format d’export de tableur.',
    API: 'Interface de programmation — une connexion directe et automatique à un autre système.',
    SSO: 'Authentification unique — connexion avec le compte de votre entreprise.',
    AI: 'Intelligence artificielle — ici, Claude rédige des brouillons cités qu’une personne relit.',
    AWS: 'Amazon Web Services — la plateforme cloud sur laquelle fonctionne Pactlab.',
    NDA: 'Accord de confidentialité — un contrat pour garder confidentielles les informations partagées.',
    HR: 'Ressources humaines — informations sur les salariés, la rémunération et la performance.',
    UTC: 'Temps universel coordonné — la norme horaire des horodatages enregistrés.',
    VDR: 'Data room virtuelle — le site sécurisé où un vendeur partage ses documents.',
    ESOP: 'Plan d’actionnariat salarié.',
    YoY: 'Sur un an — comparé au même mois un an plus tôt.',
    Drag: 'Un constat qui baisse le prix ou durcit les conditions s’il est accepté. Il est chiffré avant d’être accepté.',
    Cushion: 'Un constat qui confirme de la valeur. Il ne relève jamais le prix.',
    'Pre-Diligence': 'La première phase : décider si un pacte mérite une due diligence complète.',
    'Post-Close': 'Après le closing : préserver ce qui a été acheté et suivre les constats.',
    Sextant: 'La valorisation de Pactlab : scénarios, risques chiffrés et pont du prix demandé à une valeur.',
    QoE: 'Qualité des résultats — la part du bénéfice déclaré qui est réelle et récurrente.',
  },
  ja: {
    ARR: '年間経常収益 — 1 年分の継続的なサブスクリプション収益(MRR × 12)。',
    MRR: '月次経常収益 — 毎月請求されるサブスクリプション収益(一時的な請求を除く)。',
    ARPA: 'アカウントあたり平均収益 — MRR を有料顧客数で割った値。',
    ARPU: 'ユーザーあたり平均収益 — 継続収益をユーザー数で割った値。',
    ACV: '年間契約額 — 顧客契約の 1 年あたりの金額。',
    CAC: '顧客獲得コスト — 新規顧客 1 社を獲得するための営業・マーケティング費用。',
    LTV: '顧客生涯価値 — 取引期間全体で顧客がもたらす粗利。',
    FX: '為替 — 記録されたレートで通貨を換算すること。',
    NRR: '売上維持率(ネット) — アップグレード、ダウングレード、解約後に既存顧客から維持された収益。',
    GRR: '売上維持率(グロス) — アップグレード前に既存顧客から維持された収益。',
    EV: '企業価値 — 現金と負債を調整する前の事業全体の価値。',
    DCF: '割引キャッシュフロー法 — 将来のキャッシュフローを現在価値に割り引いて事業を評価する手法。',
    LBO: 'レバレッジド・バイアウト — 主に借入で資金を調達する買収。プライベートエクイティに典型的。',
    MOIC: '投下資本倍率 — 投資した資本がエグジット時に何倍になって戻るか。',
    IRR: '内部収益率 — 投資した資本の年率リターン。',
    EBITDA: '利払い・税・償却前利益 — 営業上の現金利益の目安。',
    FCF: 'フリーキャッシュフロー — 営業費用と投資の後に残る現金。',
    EPS: '1 株当たり利益。',
    LOI: '意向表明書 — 主要な条件を示す法的拘束力のない提案。',
    KPI: '重要業績評価指標。',
    SaaS: 'サービスとしてのソフトウェア — サブスクリプションで販売されるソフトウェア。',
    'M&A': '合併・買収。',
    SBOM: 'ソフトウェア部品表 — コードに含まれるコンポーネントとライセンスの一覧。',
    OSS: 'オープンソースソフトウェア。',
    CSV: 'カンマ区切り値 — 表計算のエクスポート形式。',
    API: 'アプリケーション・プログラミング・インターフェース — 他のシステムとの直接の自動接続。',
    SSO: 'シングルサインオン — 会社のアカウントでサインインすること。',
    AI: '人工知能 — ここでは、Claude が出典付きの下書きを作り、人が確認します。',
    AWS: 'Amazon Web Services — Pactlab が稼働するクラウド基盤。',
    NDA: '秘密保持契約 — 共有した情報を秘密に保つための契約。',
    HR: '人事 — 従業員、報酬、評価に関する情報。',
    UTC: '協定世界時 — 保存されるすべての時刻の基準。',
    VDR: 'バーチャルデータルーム — 売り手が文書を共有する安全なサイト。',
    ESOP: '従業員持株制度。',
    YoY: '前年同期比 — 1 年前の同じ月との比較。',
    Drag: '承認すると価格を下げるか条件を厳しくする所見。承認の前に価格を付けます。',
    Cushion: '価値を裏付ける所見。価格を引き上げることはありません。',
    'Pre-Diligence': '最初のフェーズ:パクトが本格的なデューデリジェンスに値するかを判断します。',
    'Post-Close': 'クロージング後:取得したものを守り、所見をフォローします。',
    Sextant: 'Pactlab の評価:シナリオ、価格付きリスク、希望価格から評価額へのブリッジ。',
    QoE: '利益の質 — 報告された利益のうち、実在し再現性のある部分。',
  },
};

/** How each language writes the terms it doesn't keep as is, mapped to the glossary's key. */
const TERM_ALIASES: Readonly<Record<string, keyof typeof GLOSSARY & string>> = {
  Belastung: 'Drag',
  Polster: 'Cushion',
  Vorprüfung: 'Pre-Diligence',
  'Nach dem Closing': 'Post-Close',
  Frein: 'Drag',
  Coussin: 'Cushion',
  'Pré-diligence': 'Pre-Diligence',
  'Post-closing': 'Post-Close',
  ドラッグ: 'Drag',
  クッション: 'Cushion',
  デューデリジェンス前: 'Pre-Diligence',
  クロージング後: 'Post-Close',
};

const GLOSS_LANGS = ['en', 'de', 'fr', 'ja'] as const;

/** The glossary key a word on screen stands for, in any language, or undefined. */
function keyOf(term: string): string | undefined {
  return GLOSSARY[term] ? term : TERM_ALIASES[term];
}

function meaningIn(key: string, lang: (typeof GLOSS_LANGS)[number]): string {
  if (lang === 'en') return GLOSSARY[key] ?? '';
  return (GLOSSARY_TRANSLATIONS[lang] as Readonly<Record<string, string>>)[key] ?? GLOSSARY[key] ?? '';
}

/**
 * The explanation in every language; the page's own (`<html lang>`) is the one shown and read (`styles.css`,
 * `[data-gloss]`), so a shared component explains a term in the reader's language without being told it.
 */
function Meanings({ termKey, srOnly }: { termKey: string; srOnly?: boolean }) {
  return (
    <>
      {GLOSS_LANGS.map((lang) => (
        <span key={lang} lang={lang} data-gloss={lang} className={srOnly ? 'sr-only' : undefined}>
          {meaningIn(termKey, lang)}
        </span>
      ))}
    </>
  );
}

/**
 * A term with its plain-words explanation on hover and keyboard focus (review item 13): abbreviations and the
 * product's own words ("Drag", "Sextant"). The explanation is part of the term's accessible name, so a screen reader
 * reads it too, in the page's language.
 */
export function Term({ term, children, className }: { term: string; children?: ReactNode; className?: string }) {
  const key = keyOf(term);
  if (!key) return <>{children ?? term}</>;
  return (
    <span className={cn('group/term relative inline-block', className)}>
      <abbr
        tabIndex={0}
        className="cursor-help no-underline decoration-dotted underline-offset-2 hover:underline focus:underline focus:outline-none"
      >
        {children ?? term}
        <span className="sr-only"> (</span>
        <Meanings termKey={key} srOnly />
        <span className="sr-only">)</span>
      </abbr>
      <span
        role="tooltip"
        aria-hidden
        className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-2 hidden w-64 -translate-x-1/2 rounded-lg bg-navy px-3 py-2 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-white shadow-xl group-hover/term:block group-focus-within/term:block"
      >
        <span className="font-bold text-indigo">{term}</span> · <Meanings termKey={key} />
      </span>
    </span>
  );
}

const escape = (term: string) => term.replace(/[&.*+?^${}()|[\]\\]/g, '\\$&');
const PATTERN = new RegExp(
  `(?<![A-Za-z])(${[...Object.keys(GLOSSARY), ...Object.keys(TERM_ALIASES)]
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join('|')})(?![A-Za-z])`,
  'g',
);

/** Text with every known term explained on hover. */
export function Glossed({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(PATTERN)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(text.slice(last, index));
    parts.push(<Term key={`${index}-${match[0]}`} term={match[0]} />);
    last = index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

/**
 * Explain terms in plain text children; anything else passes through
 * unchanged. Lets shared components gloss whatever text they are given.
 */
export function gloss(node: ReactNode): ReactNode {
  if (typeof node === 'string') return <Glossed text={node} />;
  if (Array.isArray(node)) return node.map((child, index) => (typeof child === 'string' ? <Glossed key={index} text={child} /> : child));
  return node;
}
