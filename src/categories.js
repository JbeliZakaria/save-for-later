// Turning a saved title into one of the app's collections.
//
// Two kinds of signals are used:
//   `match` — English patterns that need word boundaries and alternation.
//   `words` — plain keywords in any language, matched as substrings after the
//             text is normalised (accents, Arabic harakat, alef/ya/ta-marbuta
//             variants), so "اللوغوز" still hits "لوغو" and "diseño" hits
//             "diseno".
// Title, author and description are counted with different weights: a title
// says what the video is, a description only says what it mentions.
const CATEGORIES = [
  {
    id: 'photoshop',
    label: 'Photoshop & Design',
    hue: 205,
    color: '#5b7c99',
    icon: 'palette',
    match: [
      'photoshop',
      'photo ?shop',
      '\\bpsd\\b',
      'lightroom',
      'illustrator',
      '\\bfigma\\b',
      'canva',
      'procreate',
      'affinity',
      'typography',
      'font pairing',
      '\\blogo\\b',
      'branding',
      'brand identity',
      'mockup',
      'retouch',
      '\\bui\\b',
      '\\bux\\b',
      'wireframe',
      'design system',
      'colou?r palette',
      'poster design',
      'thumbnail design',
      '\\bdesign\\b',
      'web ?design',
    ],
    words: [
      // Arabic
      'تصميم',
      'تصاميم',
      'ديزاين',
      'فوتوشوب',
      'شعار',
      'شعارات',
      'لوغو',
      'لوجو',
      'ايقون',
      'ايقونه',
      'هويه بصريه',
      'موك اب',
      'موكاب',
      'جرافيك',
      'سوشال ميديا',
      'بوست',
      'بروشور',
      'طباعه',
      'خطوط',
      'تايبوغرافي',
      'اليستريتور',
      'كانفا',
      'فيجما',
      'ريتوش',
      'واجهه المستخدم',
      'تجربه المستخدم',
      // Spanish
      'diseno',
      'disenador',
      'logotipo',
      'maqueta',
      'retoque',
      'identidad visual',
      // French
      'identite visuelle',
      'maquette',
      'retouche',
      // German
      'gestaltung',
      'bildbearbeitung',
      'entwurf',
      // Portuguese
      'design grafico',
      'identidade visual',
      // Turkish
      'tasarim',
      'marka',
      // Indonesian
      'desain',
      'merek',
    ],
  },
  {
    id: 'video',
    label: 'Video & Motion',
    hue: 279,
    color: '#5b7c99',
    icon: 'film',
    match: [
      'premiere',
      'after effects',
      'davinci',
      '\\bresolve\\b',
      'capcut',
      'final cut',
      'motion graphic',
      'motion design',
      'motion',
      '\\bvfx\\b',
      'keyframe',
      'colou?r grad',
      'b-roll',
      'transition',
      'animat',
      '\\bblender\\b',
      '3d model',
      '3d render',
      '\\brender',
      'cinematic',
      'footage',
      'video edit',
      'editing',
      'sound design',
      '\\bsfx\\b',
    ],
    words: [
      // Arabic
      'مونتاج',
      'مونتير',
      'بريمير',
      'افتر افكت',
      'موشن جرافيك',
      'موشن',
      'تحريك',
      'انيميشن',
      'فيديو',
      'كليب',
      'تصوير',
      'كاميرا',
      'رندر',
      'كاب كات',
      'دافنشي',
      'ريزولف',
      'تاثيرات',
      'انتقالات',
      'مؤثرات',
      // Spanish
      'edicion',
      'montaje',
      'animacion',
      'cine',
      // French
      'montage',
      'animation',
      'video',
      // German
      'schnitt',
      'animation',
      'video',
      // Portuguese
      'edicao',
      'animacao',
      // Turkish
      'kurgu',
      'animasyon',
      // Indonesian
      'animasi',
      'penyuntingan',
    ],
  },
  {
    id: 'code',
    label: 'Code & Tech',
    hue: 152,
    color: '#5b7c99',
    icon: 'code',
    match: [
      'javascript',
      'typescript',
      'python',
      '\\breact\\b',
      'next\\.?js',
      'node\\.?js',
      '\\bvue\\b',
      'svelte',
      'tailwind',
      '\\bcss\\b',
      '\\bhtml\\b',
      '\\bgit\\b',
      'github',
      'docker',
      'kubernetes',
      'terminal',
      'command line',
      '\\bapi\\b',
      '\\bsql\\b',
      'database',
      'linux',
      '\\bbash\\b',
      'vscode',
      'regex',
      'deploy',
      'backend',
      'frontend',
      'coding',
      'programming',
      '\\bbug\\b',
      'debug',
      // "Powerful websites you should know" is about the web, not design.
      'websites?',
      'web ?(site|page|dev|hosting)',
      '\\bdomain\\b',
      'hosting',
      '\\burl\\b',
      'browser',
      'seo',
      'wordpress',
      'no-?code',
    ],
    words: [
      // Arabic
      'برمجه',
      'برمجيات',
      'كود',
      'اكواد',
      'تطبيق',
      'تطبيقات',
      'موقع',
      'مواقع',
      'ويب',
      'استضافه',
      'دومين',
      'سيرفر',
      'قاعده بيانات',
      'بايثون',
      'جافاسكريبت',
      'رياكت',
      'ووردبريس',
      'رفع الموقع',
      'سيو',
      'متصفح',
      // Spanish
      'programacion',
      'codigo',
      'desarrollo web',
      'pagina web',
      'sitio web',
      // French
      'programmation',
      'code',
      'developpement',
      'site web',
      // German
      'programmierung',
      'programmieren',
      'entwicklung',
      'webseite',
      // Portuguese
      'programacao',
      'codigo',
      'desenvolvimento',
      'site',
      // Turkish
      'programlama',
      'yazilim',
      'kod',
      // Indonesian
      'pemrograman',
      'kode',
      'pengembangan',
      'situs web',
    ],
  },
  {
    id: 'ai',
    label: 'AI & Automation',
    hue: 47,
    color: '#5b7c99',
    icon: 'bolt',
    match: [
      'chatgpt',
      '\\bgpt\\b',
      'openai',
      'claude',
      'midjourney',
      'stable diffusion',
      'comfyui',
      '\\bllm\\b',
      'prompt engineering',
      '\\bprompts?\\b',
      '\\bai\\b',
      'automation',
      'n8n',
      'zapier',
      'make\\.com',
      'ai agent',
      '\\bcursor\\b',
      '\\bsora\\b',
      'runway',
      'elevenlabs',
    ],
    words: [
      // Arabic
      'ذكاء اصطناعي',
      'الذكاء الاصطناعي',
      'شات جي بي تي',
      'جي بي تي',
      'برومبت',
      'برومبتات',
      'ميدجورني',
      'اتوميشن',
      'ادوات الذكاء',
      // Spanish
      'inteligencia artificial',
      'automatizacion',
      // French
      'intelligence artificielle',
      'automatisation',
      // German
      'kunstliche intelligenz',
      'automatisierung',
      // Portuguese
      'inteligencia artificial',
      'automacao',
      // Turkish
      'yapay zeka',
      'otomasyon',
      // Indonesian
      'kecerdasan buatan',
      'otomatisasi',
    ],
  },
  {
    id: 'money',
    label: 'Money & Business',
    hue: 122,
    color: '#5b7c99',
    icon: 'globe',
    match: [
      'money',
      'income',
      'revenue',
      'business',
      'client',
      'freelanc',
      'pricing',
      '\\bprice',
      '\\bsell',
      'sales',
      'marketing',
      '\\bads?\\b',
      'advertis',
      'crypto',
      'invest',
      'stock market',
      '\\btax\\b',
      'ecommerce',
      'e-commerce',
      'dropship',
      'shopify',
      'startup',
      'profit',
      'side hustle',
    ],
    words: [
      // Arabic
      'مال',
      'فلوس',
      'ربح',
      'ارباح',
      'دخل',
      'تسويق',
      'بيع',
      'شراء',
      'مشروع',
      'عمل حر',
      'فريلانس',
      'استثمار',
      'عملات رقميه',
      'كريبتو',
      'متجر',
      'تجاره الكترونيه',
      'ميزانيه',
      'اسعار',
      'سعر',
      'عميل',
      'عملاء',
      'بيزنس',
      // Spanish
      'dinero',
      'negocios',
      'ingresos',
      'ventas',
      'mercadeo',
      // French
      'argent',
      'entreprise',
      'ventes',
      'marketing',
      // German
      'geld',
      'geschaft',
      'verkauf',
      // Portuguese
      'dinheiro',
      'negocios',
      'vendas',
      // Turkish
      'para',
      'satis',
      'pazarlama',
      // Indonesian
      'uang',
      'bisnis',
      'penjualan',
    ],
  },
  {
    id: 'fitness',
    label: 'Fitness & Health',
    hue: 4,
    color: '#5b7c99',
    icon: 'heart',
    match: [
      '\\bgym\\b',
      'workout',
      '\\bsquat',
      'deadlift',
      'bench press',
      'protein',
      'muscle',
      'hypertrophy',
      'cardio',
      'stretch',
      'mobility',
      'fitness',
      'calisthenics',
      'running',
      '\\bdiet\\b',
      'calorie',
      'posture',
      'overload',
    ],
    words: [
      // Arabic (hashtags count: #جيم, #عضلات)
      'جيم',
      'عضل',
      'عضلات',
      'عضله',
      'تمرين',
      'تمارين',
      'كمال اجسام',
      'فتنس',
      'لياقه',
      'بروتين',
      'دايت',
      'تخسيس',
      'دهون',
      'كارديو',
      'سكوات',
      'بطن',
      'ارجل',
      'صحه',
      'تغذيه',
      'رياضه',
      // Spanish
      'ejercicio',
      'entrenamiento',
      'gimnasio',
      'musculo',
      'salud',
      // French
      'entrainement',
      'musculation',
      'sante',
      // German
      'training',
      'fitness',
      'muskel',
      'gesundheit',
      // Portuguese
      'treino',
      'academia',
      'saude',
      // Turkish
      'antrenman',
      'spor',
      'kas',
      'saglik',
      // Indonesian
      'latihan',
      'kebugaran',
      'otot',
    ],
  },
  {
    id: 'food',
    label: 'Food & Drink',
    hue: 21,
    color: '#5b7c99',
    icon: 'book',
    match: [
      'recipe',
      'cook',
      'bake',
      'espresso',
      'coffee',
      'latte',
      'kitchen',
      '\\bfood\\b',
      'pasta',
      'sauce',
      'bread',
      'dough',
      'meal prep',
      'air fryer',
      'grill',
      'dessert',
      'cocktail',
    ],
    words: [
      // Arabic
      'وصفه',
      'وصفات',
      'طبخ',
      'طبخه',
      'اكل',
      'طعام',
      'حلويات',
      'كيك',
      'خبز',
      'عجين',
      'قهوه',
      'مطبخ',
      'مكونات',
      'مكرونه',
      'سلطه',
      'شوربه',
      'مشروب',
      'عصير',
      'فطور',
      'غداء',
      'عشاء',
      'مقبلات',
      'مقادير',
      // Spanish
      'receta',
      'cocina',
      'comida',
      'cafe',
      // French
      'recette',
      'cuisine',
      'nourriture',
      // German
      'rezept',
      'kuche',
      'essen',
      'kaffee',
      // Portuguese
      'receita',
      'cozinha',
      // Turkish
      'tarif',
      'yemek',
      'mutfak',
      'kahve',
      // Indonesian
      'resep',
      'masakan',
      'makanan',
      'kopi',
    ],
  },
  { id: 'other', label: 'Unsorted', hue: 0, color: '#5b7c99', icon: 'folder', match: [], words: [] },
]

// Same spelling, one form: accents, Arabic harakat and letter variants all fold
// together so a keyword matches however the video spelled it.
function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0640\u064b-\u065f\u0670\u06d6-\u06ed]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ة/g, 'ه')
}

const BY_ID = new Map(CATEGORIES.map((category) => [category.id, category]))
const COMPILED = CATEGORIES.filter((category) => category.match.length || category.words.length).map(
  (category) => ({
    category,
    patterns: category.match.map((source) => new RegExp(source, 'gi')),
    words: category.words.map((word) => normalizeText(word)).filter(Boolean),
  }),
)

function countOccurrences(text, word) {
  let count = 0
  let index = text.indexOf(word)
  while (index !== -1) {
    count += 1
    index = text.indexOf(word, index + word.length)
  }
  return count
}

// A title says what the video is; the channel and description only say what it
// mentions. Fields without text simply contribute nothing.
function categorize(title, author, description) {
  const parts = [
    [normalizeText(title), 3],
    [normalizeText(author), 2],
    [normalizeText(description), 1],
  ]
  if (!parts.some(([text]) => text.trim())) return 'other'

  let best = 'other'
  let bestScore = 0

  for (const entry of COMPILED) {
    let score = 0
    for (const [text, weight] of parts) {
      for (const pattern of entry.patterns) {
        pattern.lastIndex = 0
        const hits = text.match(pattern)
        if (hits) score += hits.length * weight
      }
      for (const word of entry.words) {
        if (text.includes(word)) score += countOccurrences(text, word) * weight
      }
    }
    if (score > bestScore) {
      bestScore = score
      best = entry.category.id
    }
  }

  return best
}

function labelFor(id) {
  const category = BY_ID.get(id) || BY_ID.get('other')
  return category.label
}

module.exports = { CATEGORIES, categorize, labelFor, BY_ID, normalizeText }
